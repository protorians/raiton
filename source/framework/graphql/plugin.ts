import type { PluginInterface } from "../../types/index.ts";
import type {
    GraphQLConfigInterface,
    GraphQLContextInterface,
    GraphQLExecutionResult,
    GraphQLOperationDefinition,
    GraphQLRequestPayload,
    GraphQLSelectionNode,
} from "../../types/graphql.ts";
import { definePlugin } from "../../core/plugins/index.ts";
import { RaitonConfig } from "../../core/config/config.ts";
import { GraphQLRegistry } from "../../core/graphql/registry.ts";
import { executeGraphQL, GraphQLExecutor, toGraphQLError } from "../../core/graphql/executor.ts";
import { parseGraphQL, resolveValue } from "../../core/graphql/parser.ts";
import { GraphQLError, GRAPHQL_ERROR_CODES } from "../../core/graphql/errors.ts";
import { resolveLimits } from "../../core/graphql/limits.ts";
import { resolveAuthPolicy } from "../../core/auth/metadata.ts";
import { AuthManager } from "../../core/auth/manager.ts";
import { Injection } from "../../core/injection/index.ts";
import { buildResolverArguments } from "./decorators.ts";
import { HttpStatus } from "../enums/http-status.enum.ts";
import { HttpMethod } from "../enums/http-method.enum.ts";
import { GRAPHQL_CAPABILITIES, resolveSubscriptionTransports } from "../../core/graphql/capabilities.ts";

function isDevelopment(): boolean {
    return Boolean(
        RaitonConfig.get("develop") || (globalThis as any).__RAITON_DEV__ || process.env.NODE_ENV === "development",
    );
}

function resolveToggle(value: boolean | "auto" | undefined, development: boolean, fallback: boolean): boolean {
    if (value === "auto" || value === undefined) return development ? true : fallback;
    return value === true;
}

function graphiqlHtml(path: string): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>GraphiQL</title>
<style>html,body,#graphiql{height:100%;margin:0}</style>
<link rel="stylesheet" href="https://unpkg.com/graphiql/graphiql.min.css"/></head>
<body><div id="graphiql">Loading…</div>
<script crossorigin src="https://unpkg.com/react/umd/react.production.min.js"></script>
<script crossorigin src="https://unpkg.com/react-dom/umd/react-dom.production.min.js"></script>
<script crossorigin src="https://unpkg.com/graphiql/graphiql.min.js"></script>
<script>
const fetcher = GraphiQL.createFetcher({url: ${JSON.stringify(path)}});
ReactDOM.createRoot(document.getElementById('graphiql')).render(
  React.createElement(GraphiQL, {fetcher})
);
</script></body></html>`;
}

function hasSelection(selections: GraphQLSelectionNode[], name: string): boolean {
    return selections.some(
        (selection) =>
            selection.name === name || (selection.selections ? hasSelection(selection.selections, name) : false),
    );
}

function isMutationRequest(query: string, operationName?: string): boolean {
    try {
        const document = parseGraphQL(query);
        if (operationName) {
            return document.operations.find((operation) => operation.name === operationName)?.type === "mutation";
        }
        return document.operations.length === 1 && document.operations[0].type === "mutation";
    } catch {
        return false;
    }
}

function policyFor(operation: GraphQLOperationDefinition) {
    const construct = (operation as any).construct;
    const classPolicy = construct ? resolveAuthPolicy(construct, operation.propertyKey) : undefined;
    const roles = [...(classPolicy?.roles ?? []), ...(operation.roles ?? [])];
    const scopes = [...(classPolicy?.scopes ?? []), ...(operation.scopes ?? [])];
    if (!classPolicy && !roles.length && !scopes.length) return undefined;
    return {
        strategies: classPolicy?.strategies ?? [],
        optional: classPolicy?.optional,
        public: classPolicy?.public,
        roles: roles.length ? roles : undefined,
        scopes: scopes.length ? scopes : undefined,
        schemes: classPolicy?.schemes,
    };
}

async function authorizeOperation(
    context: any,
    operation: GraphQLOperationDefinition,
): Promise<GraphQLError | undefined> {
    const policy = policyFor(operation);
    if (!policy || policy.public) return undefined;
    const manager = AuthManager.current;
    await manager.configureFromProject();
    if (!manager.enabled) return undefined;

    const result = await manager.ensure(context, policy as any);
    if (result.decision !== "failed") {
        context.state.principal = result.principal;
        context.state.authResult = result;
        return undefined;
    }
    if (result.reason === "insufficient") {
        return new GraphQLError(GRAPHQL_ERROR_CODES.FORBIDDEN, "Forbidden", 403);
    }
    return new GraphQLError(GRAPHQL_ERROR_CODES.UNAUTHENTICATED, "Authentication required", 401);
}

async function buildContext(request: any, config: GraphQLConfigInterface): Promise<GraphQLContextInterface> {
    const state: Record<string, any> = {
        clientId: request.req?.ip ?? request.req?.remoteAddress ?? "anonymous",
    };
    for (const [key, token] of Object.entries(config.context ?? {})) {
        try {
            state[key] = Injection.get(token);
        } catch {
            state[key] = undefined;
        }
    }
    return {
        request,
        principal: request.state?.principal ?? null,
        correlationId: request.state?.requestId,
        state,
    };
}

async function readPayload(req: any, config: GraphQLConfigInterface): Promise<GraphQLRequestPayload> {
    const method = String(req.method ?? "GET").toUpperCase();
    const url = req.state?.url instanceof URL ? req.state.url : new URL(req.url ?? "/", "http://localhost");

    if (method === "GET") {
        const query = url.searchParams.get("query") ?? undefined;
        const operationName = url.searchParams.get("operationName") ?? undefined;
        const variablesRaw = url.searchParams.get("variables");
        let variables: Record<string, any> | undefined;
        if (variablesRaw) {
            try {
                variables = JSON.parse(variablesRaw);
            } catch {
                throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR, "Invalid variables JSON", 400);
            }
        }
        return { query, operationName, variables };
    }

    const body: any = req.body;
    if (body === undefined || body === null) {
        throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR, "A GraphQL request body is required", 400);
    }
    if (typeof body === "string") {
        const maxBytes = config.maxBodyBytes ?? 1_048_576;
        if (new TextEncoder().encode(body).byteLength > maxBytes) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
                `GraphQL body exceeds ${maxBytes} bytes`,
                413,
            );
        }
        const contentType = String(req.headers?.get?.("content-type") ?? "");
        if (contentType.includes("application/graphql")) return { query: body };
        try {
            return JSON.parse(body);
        } catch {
            throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR, "Invalid JSON body", 400);
        }
    }
    return body as GraphQLRequestPayload;
}

function singleSubscription(document: ReturnType<typeof parseGraphQL>, operationName: string | undefined) {
    const operation = operationName
        ? document.operations.find((entry) => entry.name === operationName)
        : document.operations.length === 1
          ? document.operations[0]
          : undefined;
    if (!operation || operation.type !== "subscription") return undefined;
    const selection = operation.selections.find((entry) => entry.kind === "field" && entry.name);
    if (!selection?.name) return undefined;
    return { operation, selection };
}

async function handleSubscription(request: any, payload: GraphQLRequestPayload): Promise<Response | undefined> {
    if (!payload.query) return undefined;
    const document = parseGraphQL(payload.query);
    const selected = singleSubscription(document, payload.operationName);
    if (!selected) return undefined;

    const definition = GraphQLRegistry.operation("subscription", selected.selection.name!);
    if (!definition) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR,
            `Unknown subscription "${selected.selection.name}"`,
            400,
        );
    }
    const context = await buildContext(request, { enabled: true } as GraphQLConfigInterface);
    const denied = await authorizeOperation(request, definition);
    if (denied) {
        request.reply.status(denied.statusCode);
        return new Response(JSON.stringify({ data: null, errors: [denied.toPayload()] }), {
            status: denied.statusCode,
            headers: { "content-type": "application/json" },
        });
    }
    context.principal = request.state?.principal ?? null;

    const args = resolveValue(selected.selection.arguments ?? {}, payload.variables ?? {});
    const construct = (definition as any).construct;
    const instance = Injection.get<Record<string, any>>(construct?.name ?? definition.resolverName);
    if (!instance || typeof instance[definition.propertyKey] !== "function") {
        throw new GraphQLError(GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR, "Subscription resolver is missing", 500);
    }
    const invocation = buildResolverArguments(definition, args, context);
    const source = instance[definition.propertyKey].apply(instance, invocation);

    if (!source || typeof source[Symbol.asyncIterator] !== "function") {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR,
            "Subscription must return an AsyncIterable",
            500,
        );
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const send = (event: string, data: unknown) => {
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            };
            send("next", { data: null });
            try {
                for await (const value of source as AsyncIterable<any>) {
                    send("next", { data: { [selected.selection.alias ?? selected.selection.name!]: value } });
                }
                send("complete", {});
            } catch (error: any) {
                send("error", {
                    errors: [
                        { message: String(error?.message ?? error), extensions: { code: "INTERNAL_SERVER_ERROR" } },
                    ],
                });
            } finally {
                controller.close();
            }
        },
    });

    return new Response(stream, {
        status: 200,
        headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-cache",
            connection: "keep-alive",
        },
    });
}

async function handleRequest(request: any, config: GraphQLConfigInterface): Promise<GraphQLExecutionResult | string> {
    const development = isDevelopment();
    const method = String(request.req?.method ?? "GET").toUpperCase();
    const payload = await readPayload(request.req ?? request, config);

    if (!payload.query) {
        if (method === "GET" && resolveToggle(config.graphiql, development, false)) {
            return graphiqlHtml(config.path ?? "/graphql");
        }
        throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR, "A GraphQL query is required", 400);
    }

    if (method === "GET" && isMutationRequest(payload.query, payload.operationName)) {
        throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_MUTATION_VIA_GET, "Mutations are not allowed over GET", 405);
    }

    const context = await buildContext(request, config);
    const introspection = resolveToggle(config.introspection, development, false);
    const executor = new GraphQLExecutor({
        context,
        limits: config.limits,
        introspection,
        authorize: async (operation) => {
            const denied = await authorizeOperation(request, operation);
            context.principal = request.state?.principal ?? null;
            return denied;
        },
    });
    return executor.execute(payload);
}

export const graphqlPlugin = (options: GraphQLConfigInterface = {}): PluginInterface =>
    definePlugin((scope) => {
        const config: GraphQLConfigInterface = {
            enabled: true,
            path: "/graphql",
            graphiql: "auto",
            introspection: "auto",
            ...(RaitonConfig.get("graphql") ?? {}),
            ...options,
        };
        const path = config.path ?? "/graphql";
        if (config.subscriptions?.enabled) {
            const transports = resolveSubscriptionTransports(config.subscriptions.transports);
            config.subscriptions = { ...config.subscriptions, transports };
        }

        const handler = async (request: any) => {
            try {
                const accept = String(request.req?.headers?.get?.("accept") ?? "");
                if (config.subscriptions?.enabled && accept.includes("text/event-stream")) {
                    const payload = await readPayload(request.req ?? request, config);
                    const stream = await handleSubscription(request, payload);
                    if (stream) return stream;
                }
                const result = await handleRequest(request, config);
                request.reply.header("cache-control", "no-store");
                if (typeof result === "string") {
                    request.reply.type("text/html");
                    return result;
                }
                request.reply.type("application/json");
                return result;
            } catch (error: any) {
                const graphError = toGraphQLError(error);
                request.reply.status(graphError.statusCode);
                request.reply.type("application/json");
                return { data: null, errors: [graphError.toPayload()] };
            }
        };
        (handler as any)._raitonInternal = true;
        (handler as any)._raitonGraphQL = true;

        scope.get(path, handler);
        scope.route(HttpMethod.POST, path, handler);
        scope.route(HttpMethod.OPTIONS, path, async (request: any) => {
            request.reply.status(HttpStatus.NO_CONTENT);
            request.reply.header("allow", "GET, POST, OPTIONS");
            return "";
        });
    }, "graphql");

/** GraphQL health/metrics metadata for the manifest and CLI. */
export function graphqlSnapshot() {
    return {
        ...GraphQLRegistry.snapshot(),
        capabilities: GRAPHQL_CAPABILITIES,
        operations: GraphQLRegistry.operations().map((operation) => ({
            name: operation.name,
            type: operation.type,
            resolver: operation.resolverName,
            propertyKey: operation.propertyKey,
            args: Object.keys(operation.args ?? {}),
            roles: operation.roles ?? [],
            scopes: operation.scopes ?? [],
        })),
        resolvers: GraphQLRegistry.resolvers().map((resolver) => resolver.name),
    };
}

export { resolveLimits, hasSelection, executeGraphQL };
