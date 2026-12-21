import type {
    GraphQLFieldDefinition,
    GraphQLOperationDefinition,
    GraphQLOperationType,
    GraphQLResolverMetadataInterface,
    GraphQLTypeDefinition,
} from "../../types/graphql.ts";
import { GraphQLError, GRAPHQL_ERROR_CODES } from "./errors.ts";
import { GraphQLSchemaBuilder } from "./schema.ts";

/**
 * GraphQL registry (spec 007). Types and operations are registered at import
 * time by decorators, then compiled into a schema snapshot once.
 */
export class GraphQLRegistry {
    private static _operations = new Map<string, GraphQLOperationDefinition>();
    private static _types = new Map<string, GraphQLTypeDefinition>();
    private static _resolvers = new Map<string, GraphQLResolverMetadataInterface>();
    private static _snapshot?: ReturnType<GraphQLSchemaBuilder["snapshot"]>;

    static registerOperation(operation: GraphQLOperationDefinition): void {
        const key = `${operation.type}:${operation.name}`;
        const existing = this._operations.get(key);
        if (existing && existing.resolverName !== operation.resolverName) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_VALIDATION_ERROR,
                `Duplicate GraphQL operation "${operation.name}" (${operation.type}). ` +
                    `Declared by ${existing.resolverName} and ${operation.resolverName}.`,
                500,
            );
        }
        this._operations.set(key, operation);
        this._snapshot = undefined;
    }

    static registerType(type: GraphQLTypeDefinition): void {
        this._types.set(type.name, type);
        this._snapshot = undefined;
    }

    static registerResolver(metadata: GraphQLResolverMetadataInterface): void {
        this._resolvers.set(metadata.name, metadata);
    }

    static operation(type: GraphQLOperationType, name: string): GraphQLOperationDefinition | undefined {
        return this._operations.get(`${type}:${name}`);
    }

    static operations(): GraphQLOperationDefinition[] {
        return [...this._operations.values()].sort((left, right) =>
            `${left.type}:${left.name}`.localeCompare(`${right.type}:${right.name}`),
        );
    }

    static types(): GraphQLTypeDefinition[] {
        return [...this._types.values()];
    }

    static resolvers(): GraphQLResolverMetadataInterface[] {
        return [...this._resolvers.values()];
    }

    static type(name: string): GraphQLTypeDefinition | undefined {
        return this._types.get(name);
    }

    static snapshot() {
        if (!this._snapshot) {
            const builder = new GraphQLSchemaBuilder();
            this._snapshot = builder.snapshot(this.operations(), this.types());
        }
        return this._snapshot;
    }

    static sdl(): string {
        return this.snapshot().sdl;
    }

    static hash(): string {
        return this.snapshot().hash;
    }

    static clear(): void {
        this._operations.clear();
        this._types.clear();
        this._resolvers.clear();
        this._snapshot = undefined;
    }
}
