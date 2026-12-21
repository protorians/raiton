import type {
    GraphQLContextInterface,
    GraphQLDocumentNode,
    GraphQLExecutionResult,
    GraphQLErrorPayload,
    GraphQLOperationDefinition,
    GraphQLRequestPayload,
    GraphQLSelectionNode,
} from "../../types/graphql.ts";
import { GraphQLError, GRAPHQL_ERROR_CODES } from "./errors.ts";
import { GraphQLRegistry } from "./registry.ts";
import { parseGraphQL, resolveValue } from "./parser.ts";
import { enforceLimits, enforceRateLimit, resolveLimits } from "./limits.ts";
import { buildResolverArguments } from "../../framework/graphql/decorators.ts";
import { validateContract } from "../../contracts/schema.ts";
import { Injection } from "../injection/index.ts";

export interface GraphQLExecutorOptions {
    context: GraphQLContextInterface;
    limits?: import("../../types/graphql.ts").GraphQLLimitsInterface;
    introspection?: boolean;
    /** Reject an operation before running its resolver. */
    authorize?: (operation: GraphQLOperationDefinition) => Promise<GraphQLError | undefined>;
    now?: () => number;
}

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    if (!ms || ms <= 0) return promise;
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(
                new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_TIMEOUT, `GraphQL operation timed out after ${ms}ms`, 504),
            );
        }, ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

function selectionName(selection: GraphQLSelectionNode): string {
    return selection.alias ?? selection.name ?? "";
}

function applyDirectives(selection: GraphQLSelectionNode, variables: Record<string, any>): boolean {
    const directives = selection.directives;
    if (!directives) return true;
    for (const [name, args] of Object.entries(directives)) {
        const resolved = resolveValue(args, variables);
        if (name === "skip" && resolved.if === true) return false;
        if (name === "include" && resolved.if === false) return false;
    }
    return true;
}

function expandSelections(
    selections: GraphQLSelectionNode[],
    document: GraphQLDocumentNode,
    variables: Record<string, any>,
): GraphQLSelectionNode[] {
    const output: GraphQLSelectionNode[] = [];
    for (const selection of selections) {
        if (!applyDirectives(selection, variables)) continue;
        if (selection.kind === "fragment") {
            const fragment = document.fragments[selection.fragmentName ?? ""];
            if (fragment) output.push(...expandSelections(fragment.selections, document, variables));
            continue;
        }
        if (selection.kind === "inline-fragment") {
            output.push(...expandSelections(selection.selections ?? [], document, variables));
            continue;
        }
        output.push(selection);
    }
    return output;
}

function project(
    value: any,
    selections: GraphQLSelectionNode[],
    document: GraphQLDocumentNode,
    variables: Record<string, any>,
    path: Array<string | number>,
    errors: GraphQLErrorPayload[],
): any {
    if (value === null || value === undefined) return null;
    if (Array.isArray(value)) {
        return value.map((item, index) => project(item, selections, document, variables, [...path, index], errors));
    }
    const expanded = expandSelections(selections, document, variables);
    const output: Record<string, any> = {};

    for (const selection of expanded) {
        const name = selection.name!;
        const key = selectionName(selection);
        if (name === "__typename") {
            output[key] = value?.__typename ?? Object.getPrototypeOf(value)?.constructor?.name ?? "Object";
            continue;
        }
        const raw = typeof value === "object" ? value[name] : undefined;
        if (selection.selections?.length) {
            output[key] = project(raw, selection.selections, document, variables, [...path, key], errors);
        } else {
            output[key] = raw === undefined ? null : raw;
        }
    }
    return output;
}

function introspectionValue(
    selections: GraphQLSelectionNode[],
    document: GraphQLDocumentNode,
    variables: Record<string, any>,
) {
    return project(schemaIntrospection(), selections, document, variables, [], []);
}

function schemaIntrospection() {
    const snapshot = GraphQLRegistry.snapshot();
    const operations = GraphQLRegistry.operations();
    return {
        queryType: { name: "Query" },
        mutationType: { name: "Mutation" },
        subscriptionType: { name: "Subscription" },
        types: [
            {
                name: "Query",
                kind: "OBJECT",
                fields: operations
                    .filter((operation) => operation.type === "query")
                    .map((operation) => ({
                        name: operation.name,
                        description: operation.description,
                        args: Object.entries(operation.args ?? {}).map(([name, argument]) => ({
                            name,
                            type: { name: argument.schema?.type ?? "JSON", kind: "SCALAR" },
                            defaultValue:
                                argument.defaultValue !== undefined ? JSON.stringify(argument.defaultValue) : null,
                        })),
                        type: { name: "JSON", kind: "SCALAR" },
                    })),
            },
            {
                name: "Mutation",
                kind: "OBJECT",
                fields: operations
                    .filter((operation) => operation.type === "mutation")
                    .map((operation) => ({
                        name: operation.name,
                        description: operation.description,
                        args: [],
                        type: { name: "JSON", kind: "SCALAR" },
                    })),
            },
            {
                name: "Subscription",
                kind: "OBJECT",
                fields: operations
                    .filter((operation) => operation.type === "subscription")
                    .map((operation) => ({
                        name: operation.name,
                        description: operation.description,
                        args: [],
                        type: { name: "JSON", kind: "SCALAR" },
                    })),
            },
            ...snapshot.types.map((name) => ({ name, kind: "OBJECT" })),
        ],
    };
}

function typeIntrospection(name?: string) {
    if (!name) return null;
    const operation = GraphQLRegistry.operations().find((entry) => entry.name === name);
    if (operation) {
        return {
            name: operation.name,
            kind: "FIELD_DEFINITION",
            description: operation.description ?? null,
        };
    }
    if (GraphQLRegistry.snapshot().types.includes(name)) {
        return { name, kind: "OBJECT", description: null };
    }
    return null;
}

export class GraphQLExecutor {
    constructor(private readonly options: GraphQLExecutorOptions) {}

    async execute(payload: GraphQLRequestPayload): Promise<GraphQLExecutionResult> {
        const limits = resolveLimits(this.options.limits);
        const variables = payload.variables ?? {};

        try {
            if (!payload.query || !payload.query.trim()) {
                throw new GraphQLError(
                    GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR,
                    "A GraphQL query is required",
                    400,
                );
            }
            const document = parseGraphQL(payload.query);
            enforceLimits(document, payload.query, variables, limits);
            enforceRateLimit(
                (this.options.context.state as any)?.clientId ?? this.options.context.principal?.id ?? "anonymous",
                limits,
            );

            const operation = selectOperation(document, payload.operationName);
            const data: Record<string, any> = {};
            const errors: GraphQLExecutionResult["errors"] = [];

            for (const selection of expandSelections(operation.selections, document, variables)) {
                if (selection.kind !== "field" || !selection.name) continue;
                const name = selection.name;
                const key = selectionName(selection);

                if (name === "__typename") {
                    data[key] =
                        operation.type === "mutation"
                            ? "Mutation"
                            : operation.type === "subscription"
                              ? "Subscription"
                              : "Query";
                    continue;
                }
                if (name === "__schema" || name === "__type") {
                    if (this.options.introspection === false) {
                        errors.push(
                            new GraphQLError(
                                GRAPHQL_ERROR_CODES.GRAPHQL_INTROSPECTION_DISABLED,
                                "GraphQL introspection is disabled",
                                400,
                                undefined,
                                [key],
                            ).toPayload(),
                        );
                        data[key] = null;
                        continue;
                    }
                    const args = resolveValue(selection.arguments ?? {}, variables);
                    const value = name === "__schema" ? schemaIntrospection() : typeIntrospection(args.name);
                    data[key] = project(value, selection.selections ?? [], document, variables, [key], errors);
                    continue;
                }

                const definition = GraphQLRegistry.operation(operation.type, name);
                if (!definition) {
                    errors.push(
                        new GraphQLError(
                            GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR,
                            `Cannot query field "${name}" on type "${operation.type === "query" ? "Query" : operation.type === "mutation" ? "Mutation" : "Subscription"}"`,
                            400,
                            undefined,
                            [key],
                        ).toPayload(),
                    );
                    data[key] = null;
                    continue;
                }

                const args = resolveValue(selection.arguments ?? {}, variables);
                try {
                    const fieldValue = await this.executeField(definition, args, document, variables, [key], errors);
                    data[key] = selection.selections?.length
                        ? project(fieldValue, selection.selections, document, variables, [key], errors)
                        : (fieldValue ?? null);
                } catch (error: any) {
                    if (process.env.GRAPHQL_DEBUG) console.error(error?.stack ?? error);
                    const graphError = toGraphQLError(error, [key]);
                    errors.push(graphError.toPayload());
                    data[key] = null;
                }
            }

            return {
                data,
                ...(errors.length ? { errors } : {}),
            };
        } catch (error: any) {
            const graphError = toGraphQLError(error);
            return {
                data: null,
                errors: [graphError.toPayload()],
            };
        }
    }

    private async executeField(
        definition: GraphQLOperationDefinition,
        args: Record<string, any>,
        document: GraphQLDocumentNode,
        variables: Record<string, any>,
        path: Array<string | number>,
        errors: GraphQLErrorPayload[],
    ): Promise<any> {
        if (this.options.authorize) {
            const denied = await this.options.authorize(definition);
            if (denied) throw denied;
        }

        const validated: Record<string, any> = {};
        for (const [name, argument] of Object.entries(definition.args ?? {})) {
            const value = args[name];
            if (value === undefined) {
                if (argument.required !== false) {
                    throw new GraphQLError(
                        GRAPHQL_ERROR_CODES.VALIDATION_ERROR,
                        `Argument "${name}" is required`,
                        400,
                        { field: name },
                        [...path, name],
                    );
                }
                continue;
            }
            const result = await validateContract(argument.schema, value);
            if (!result.success) {
                throw new GraphQLError(
                    GRAPHQL_ERROR_CODES.VALIDATION_ERROR,
                    `Invalid argument "${name}"`,
                    400,
                    result.issues,
                    [...path, name],
                );
            }
            validated[name] = result.value;
        }

        const construct = (definition as any).construct;
        let instance: any;
        try {
            instance = Injection.get<Record<string, any>>(construct?.name ?? definition.resolverName);
        } catch {
            instance = undefined;
        }
        if (!instance) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR,
                `GraphQL resolver "${definition.resolverName}" is not registered`,
                500,
            );
        }

        const resolver = instance[definition.propertyKey];
        if (typeof resolver !== "function") {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR,
                `GraphQL resolver method "${definition.propertyKey}" is missing`,
                500,
            );
        }

        const invocation = buildResolverArguments(definition, validated, this.options.context);
        const result = await timeout(
            Promise.resolve(resolver.apply(instance, invocation)),
            this.options.limits?.timeoutMs ?? 5_000,
        );
        return result;
    }
}

export function selectOperation(document: GraphQLDocumentNode, operationName?: string) {
    if (operationName) {
        const match = document.operations.find((operation) => operation.name === operationName);
        if (!match) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_OPERATION_NOT_FOUND,
                `Operation "${operationName}" was not found`,
                400,
            );
        }
        return match;
    }
    if (document.operations.length !== 1) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR,
            "operationName is required when the document contains several operations",
            400,
        );
    }
    return document.operations[0];
}

export function toGraphQLError(error: any, path?: Array<string | number>): GraphQLError {
    if (error instanceof GraphQLError) {
        if (!error.path && path) (error as any).path = path;
        return error;
    }
    return new GraphQLError(
        GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR,
        error?.message ? String(error.message) : "Internal server error",
        500,
        undefined,
        path,
    );
}

export async function executeGraphQL(
    payload: GraphQLRequestPayload,
    options: GraphQLExecutorOptions,
): Promise<GraphQLExecutionResult> {
    return new GraphQLExecutor(options).execute(payload);
}
