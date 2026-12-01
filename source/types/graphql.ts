/**
 * GraphQL API types (spec 007). The runtime consumes TypeBox contracts; the
 * `graphql` package is optional and loaded lazily.
 */
import type {TSchema} from "@sinclair/typebox";
import type {ContextInterface} from "./core.ts";
import type {AuthPrincipal} from "./auth.ts";

export type GraphQLOperationType = "query" | "mutation" | "subscription";

export interface GraphQLConfigInterface {
    /** Defaults to `false`. */
    enabled?: boolean;
    /** HTTP mount path. @default '/graphql' */
    path?: string;
    /** GraphiQL in development. @default 'auto' */
    graphiql?: boolean | "auto";
    /** Introspection in development. @default 'auto' */
    introspection?: boolean | "auto";
    /** Maximum accepted request body size. @default 1048576 */
    maxBodyBytes?: number;
    /** Request timeout in milliseconds. @default 5000 */
    timeoutMs?: number;
    limits?: GraphQLLimitsInterface;
    subscriptions?: GraphQLSubscriptionsConfigInterface;
    /** Extra context values, resolved from the container. */
    context?: Record<string, string>;
}

export interface GraphQLLimitsInterface {
    /** Maximum selection depth. @default 10 */
    depth?: number;
    /** Maximum computed complexity. @default 1000 */
    complexity?: number;
    /** Maximum aliases per document. @default 50 */
    aliases?: number;
    /** Maximum document size, in bytes. @default 65536 */
    documentBytes?: number;
    /** Maximum variables size, in bytes. @default 65536 */
    variableBytes?: number;
    /** Operation timeout in milliseconds. @default 5000 */
    timeoutMs?: number;
    /** Maximum operations per minute per request identity. 0 disables. @default 0 */
    rateLimitPerMinute?: number;
}

export interface GraphQLSubscriptionsConfigInterface {
    enabled?: boolean;
    /** Transports advertised by this runtime. @default ['sse'] */
    transports?: Array<"sse" | "websocket">;
    /** Maximum concurrent subscriptions per connection. @default 100 */
    maxConnections?: number;
    /** Event name used for transport-level pings. */
    heartbeatMs?: number;
}

export interface GraphQLContextInterface<TState = Record<string, any>> {
    /** Framework request context. */
    request: ContextInterface;
    principal: AuthPrincipal | null;
    correlationId?: string;
    state: TState;
    /** Values resolved from `graphql.context`. */
    [key: string]: any;
}

export interface GraphQLArgumentDefinition {
    name: string;
    schema: TSchema;
    description?: string;
    defaultValue?: unknown;
    required?: boolean;
}

export interface GraphQLFieldDefinition {
    name: string;
    type: TSchema;
    description?: string;
    args: Record<string, GraphQLArgumentDefinition>;
    /** Type name for object fields, when not a root operation. */
    objectType?: string;
    operation?: GraphQLOperationType;
    resolver: (args: Record<string, any>, context: GraphQLContextInterface) => any;
    /** Roles/scopes are enforced by the auth layer before execution. */
    roles?: string[];
    scopes?: string[];
}

export interface GraphQLResolverMetadataInterface {
    name: string;
    typeName?: string;
    fields: GraphQLFieldDefinition[];
}

export interface GraphQLTypeDefinition {
    name: string;
    schema: TSchema;
    description?: string;
    /** Object type name used by SDL. */
    kind?: "object" | "input" | "enum" | "scalar" | "union" | "interface";
}

export interface GraphQLOperationDefinition {
    name: string;
    type: GraphQLOperationType;
    args?: Record<string, GraphQLArgumentDefinition>;
    schema?: TSchema;
    handler: (source: any, args: Record<string, any>, context: GraphQLContextInterface) => any;
    roles?: string[];
    scopes?: string[];
    resolverName: string;
    propertyKey: string;
    description?: string;
}

export interface GraphQLErrorLocation {
    line: number;
    column: number;
}

export interface GraphQLErrorExtensions {
    code: string;
    statusCode?: number;
    details?: any;
    [key: string]: any;
}

export interface GraphQLErrorPayload {
    message: string;
    locations?: GraphQLErrorLocation[];
    path?: Array<string | number>;
    extensions: GraphQLErrorExtensions;
}

export interface GraphQLRequestPayload {
    query?: string;
    operationName?: string;
    variables?: Record<string, any>;
    extensions?: Record<string, any>;
}

export interface GraphQLExecutionResult {
    data?: Record<string, any> | null;
    errors?: GraphQLErrorPayload[];
    extensions?: Record<string, any>;
}

export interface GraphQLDocumentNode {
    operations: GraphQLOperationNode[];
    fragments: Record<string, GraphQLFragmentNode>;
}

export interface GraphQLOperationNode {
    type: "query" | "mutation" | "subscription";
    name?: string;
    selections: GraphQLSelectionNode[];
}

export interface GraphQLFragmentNode {
    name: string;
    typeCondition?: string;
    selections: GraphQLSelectionNode[];
}

export interface GraphQLSelectionNode {
    kind: "field" | "fragment" | "inline-fragment";
    name?: string;
    alias?: string;
    arguments?: Record<string, any>;
    selections?: GraphQLSelectionNode[];
    fragmentName?: string;
    typeCondition?: string;
    directives?: Record<string, any>;
}

export interface GraphQLSchemaSnapshot {
    sdl: string;
    hash: string;
    types: string[];
    operations: string[];
}

export interface GraphQLHarnessOptionsInterface {
    schema?: Record<string, any>;
    resolvers?: Array<import("./contruct.ts").ConstructorType>;
    context?: Partial<GraphQLContextInterface>;
}

export interface GraphQLHarnessInterface {
    execute(
        query: string,
        variables?: Record<string, any>,
        operationName?: string,
    ): Promise<GraphQLExecutionResult>;
    sdl(): string;
    reset(): void;
}
