import "reflect-metadata";
import type { TSchema } from "@sinclair/typebox";
import { LifetimeEnum } from "@protorians/core";
import { Injectable } from "../decorators/injection.decorator.ts";
import { GraphQLRegistry } from "../../core/graphql/registry.ts";
import type {
    GraphQLArgumentDefinition,
    GraphQLContextInterface,
    GraphQLOperationDefinition,
    GraphQLOperationType,
    GraphQLResolverMetadataInterface,
} from "../../types/graphql.ts";

export const GRAPHQL_ARGUMENTS = Symbol.for("raiton:graphql:arguments");
export const GRAPHQL_DECLARED_ARGS = Symbol.for("raiton:graphql:declared-arguments");
export const GRAPHQL_RESOLVER = Symbol.for("raiton:graphql:resolver");

interface ArgumentMetadata extends GraphQLArgumentDefinition {
    index: number;
    context?: boolean;
    principal?: boolean;
}

export interface QueryOptions {
    description?: string;
    result?: TSchema;
    args?: Record<string, GraphQLArgumentDefinition>;
    roles?: string[];
    scopes?: string[];
}

function resolverMetadata(target: any, typeName?: string): GraphQLResolverMetadataInterface {
    let metadata = Reflect.getMetadata(GRAPHQL_RESOLVER, target) as GraphQLResolverMetadataInterface | undefined;
    if (!metadata) {
        metadata = { name: target.name, typeName, fields: [] };
        Reflect.defineMetadata(GRAPHQL_RESOLVER, metadata, target);
        Reflect.defineMetadata(GRAPHQL_RESOLVER, metadata, target.prototype);
    }
    if (typeName) metadata.typeName = typeName;
    return metadata;
}

/**
 * Mark a class as a GraphQL resolver. Resolvers are DI singletons and are
 * discovered like any other artifact (filename suffix or bridge).
 */
export function Resolver(typeName?: string) {
    return (target: any) => {
        const metadata = resolverMetadata(target, typeName);
        metadata.name = target.name;
        Injectable(LifetimeEnum.SINGLETON, target.name)(target);
        GraphQLRegistry.registerResolver(metadata);
    };
}

function operationDecorator(type: GraphQLOperationType) {
    return (name: string, options: QueryOptions = {}) => {
        return (target: any, propertyKey: string) => {
            const args = Reflect.getMetadata(GRAPHQL_ARGUMENTS, target, propertyKey) as ArgumentMetadata[] | undefined;
            const declared = Reflect.getMetadata(GRAPHQL_DECLARED_ARGS, target, propertyKey) as
                Record<string, GraphQLArgumentDefinition> | undefined;
            const definition: GraphQLOperationDefinition = {
                name,
                type,
                description: options.description,
                schema: options.result,
                args: {
                    ...(options.args ?? {}),
                    ...Object.fromEntries(
                        (args ?? [])
                            .filter((argument) => !argument.context && !argument.principal)
                            .map((argument, index) => [
                                argument.name,
                                {
                                    name: argument.name,
                                    schema: argument.schema,
                                    description: argument.description,
                                    defaultValue: argument.defaultValue,
                                    required: argument.required ?? true,
                                },
                            ]),
                    ),
                    ...(declared ?? {}),
                },
                roles: options.roles,
                scopes: options.scopes,
                resolverName: target.constructor.name,
                propertyKey,
                handler: (source: any, args: Record<string, any>) => source,
            };
            (definition as any).construct = target.constructor;
            (definition as any).arguments = args ?? [];
            GraphQLRegistry.registerOperation(definition);
        };
    };
}

export const Query = operationDecorator("query");
export const Mutation = operationDecorator("mutation");
export const Subscription = operationDecorator("subscription");

/** Declare a GraphQL argument for a resolver method. */
export function Arg(
    name: string,
    schema: TSchema,
    options: { description?: string; defaultValue?: unknown; required?: boolean } = {},
) {
    return (target: any, propertyKey: string, indexOrDescriptor?: number | PropertyDescriptor) => {
        // Used as a method decorator: this declares the argument for the schema.
        if (typeof indexOrDescriptor !== "number") {
            const declared =
                (Reflect.getMetadata(GRAPHQL_DECLARED_ARGS, target, propertyKey) as
                    Record<string, GraphQLArgumentDefinition> | undefined) ?? {};
            declared[name] = {
                name,
                schema,
                description: options.description,
                defaultValue: options.defaultValue,
                required: options.required ?? true,
            };
            Reflect.defineMetadata(GRAPHQL_DECLARED_ARGS, declared, target, propertyKey);
            return;
        }
        // Used as a parameter decorator: this binds the runtime value.
        const metadata =
            (Reflect.getMetadata(GRAPHQL_ARGUMENTS, target, propertyKey) as ArgumentMetadata[] | undefined) ?? [];
        metadata.push({
            index: indexOrDescriptor,
            name,
            schema,
            description: options.description,
            defaultValue: options.defaultValue,
            required: options.required ?? true,
        });
        Reflect.defineMetadata(GRAPHQL_ARGUMENTS, metadata, target, propertyKey);
    };
}

/** Inject the GraphQL execution context into a resolver argument. */
export function GqlContext() {
    return (target: any, propertyKey: string, index: number) => {
        const metadata =
            (Reflect.getMetadata(GRAPHQL_ARGUMENTS, target, propertyKey) as ArgumentMetadata[] | undefined) ?? [];
        metadata.push({
            index,
            name: "__context",
            context: true,
            schema: {} as TSchema,
            required: true,
        });
        Reflect.defineMetadata(GRAPHQL_ARGUMENTS, metadata, target, propertyKey);
    };
}

/** Inject the authenticated principal (or `null`) into a resolver argument. */
export function GqlCurrentUser() {
    return (target: any, propertyKey: string, index: number) => {
        const metadata =
            (Reflect.getMetadata(GRAPHQL_ARGUMENTS, target, propertyKey) as ArgumentMetadata[] | undefined) ?? [];
        metadata.push({
            index,
            name: "__user",
            principal: true,
            schema: {} as TSchema,
            required: true,
        });
        Reflect.defineMetadata(GRAPHQL_ARGUMENTS, metadata, target, propertyKey);
    };
}

/** Register a named GraphQL type from a TypeBox contract. */
export function defineType(name: string, schema: TSchema, kind: "object" | "input" = "object") {
    const titled = { ...schema, title: name } as TSchema;
    GraphQLRegistry.registerType({ name, schema: titled, kind });
    return titled;
}

/** Build resolver arguments from the operation metadata. */
export function buildResolverArguments(
    operation: GraphQLOperationDefinition,
    input: Record<string, any>,
    context: GraphQLContextInterface,
): any[] {
    const argumentsMetadata = ((operation as any).arguments ?? []) as ArgumentMetadata[];
    const maxIndex = argumentsMetadata.reduce((max, argument) => Math.max(max, argument.index), -1);
    const args: any[] = new Array(maxIndex + 1);

    for (const argument of argumentsMetadata) {
        if (argument.context) {
            args[argument.index] = context;
            continue;
        }
        if (argument.principal) {
            args[argument.index] = context.principal;
            continue;
        }
        const value = input[argument.name] !== undefined ? input[argument.name] : argument.defaultValue;
        args[argument.index] = value;
    }
    return args;
}
