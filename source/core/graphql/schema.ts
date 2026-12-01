import type {TSchema} from "@sinclair/typebox";
import {createHash} from "node:crypto";
import type {
    GraphQLArgumentDefinition,
    GraphQLOperationDefinition,
    GraphQLSchemaSnapshot,
    GraphQLTypeDefinition,
} from "../../types/graphql.ts";

function capitalize(value: string): string {
    return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function sanitize(value: string): string {
    return value.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1");
}

export function scalarFor(schema: any): string {
    if (!schema || typeof schema !== "object") return "JSON";
    if (schema.const !== undefined) return typeof schema.const === "string" ? "String" : "JSON";
    if (Array.isArray(schema.enum) && schema.enum.every((value: any) => typeof value === "string")) {
        return "String";
    }
    switch (schema.type) {
        case "string":
            return schema.format === "uuid" ? "ID" : "String";
        case "integer":
            return "Int";
        case "number":
            return "Float";
        case "boolean":
            return "Boolean";
        case "null":
            return "JSON";
        default:
            return "JSON";
    }
}

export function isEnumSchema(schema: any): boolean {
    if (!schema) return false;
    if (Array.isArray(schema.enum) && schema.enum.length && schema.enum.every((value: any) => typeof value === "string")) return true;
    if (Array.isArray(schema.anyOf) && schema.anyOf.length) {
        return schema.anyOf.every((item: any) => typeof item?.const === "string");
    }
    return false;
}

export function enumValues(schema: any): string[] {
    if (Array.isArray(schema?.enum)) return schema.enum.map(String);
    if (Array.isArray(schema?.anyOf)) return schema.anyOf.map((item: any) => String(item.const));
    return [];
}

export function isOptionalProperty(schema: any, key: string): boolean {
    const required = Array.isArray(schema?.required) ? schema.required : [];
    return !required.includes(key);
}

/**
 * Convert a TypeBox contract to an SDL type declaration. Nested objects and
 * enums are emitted as named types so the SDL remains valid GraphQL.
 */
export class GraphQLSchemaBuilder {
    private types = new Map<string, string>();
    private typeNames = new Set<string>();

    registerType(name: string, schema: TSchema, kind: "object" | "input" = "object"): string {
        const safe = sanitize(name);
        const sdl = kind === "input"
            ? this.buildInputObject(safe, schema)
            : this.buildObject(safe, schema);
        this.types.set(safe, sdl);
        this.typeNames.add(safe);
        return safe;
    }

    typeFor(schema: any, hint: string, input = false): string {
        if (!schema || typeof schema !== "object") return "JSON";
        if (isEnumSchema(schema)) {
            return this.buildEnum(hint, schema, input);
        }
        if (schema.type === "array") {
            const inner = this.typeFor(schema.items ?? {}, `${hint}Item`, input);
            return `[${inner}]`;
        }
        if (schema.type === "object" && schema.properties) {
            const name = sanitize(schema.title ?? hint);
            if (!this.typeNames.has(name)) {
                if (input) this.buildInputObject(name, schema);
                else this.buildObject(name, schema);
            }
            return name;
        }
        if (schema.anyOf && schema.anyOf.length) {
            // A union of object types becomes a GraphQL union of named types.
            const members = schema.anyOf
                .map((item: any, index: number) => this.typeFor(item, `${hint}${index + 1}`, input))
                .filter((name: string) => name !== "JSON");
            if (members.length > 1) {
                const name = sanitize(hint);
                if (!this.typeNames.has(name)) {
                    this.types.set(name, `union ${name} = ${[...new Set(members)].join(" | ")}`);
                    this.typeNames.add(name);
                }
                return name;
            }
            if (members.length === 1) return members[0];
        }
        return scalarFor(schema);
    }

    buildObject(name: string, schema: any): string {
        if (this.typeNames.has(name) && this.types.has(name)) return name;
        const properties = schema?.properties ?? {};
        const fields: string[] = [];
        for (const [key, value] of Object.entries(properties)) {
            const fieldType = this.typeFor(value, `${name}${capitalize(key)}`);
            const required = !isOptionalProperty(schema, key);
            const description = (value as any)?.description
                ? `  """${String((value as any).description).replace(/"""/g, '\\"\\"\\"')}"""\n`
                : "";
            fields.push(`${description}  ${sanitize(key)}: ${fieldType}${required ? "!" : ""}`);
        }
        const description = schema?.description
            ? `"""${String(schema.description).replace(/"""/g, '\\"\\"\\"')}"""\n`
            : "";
        const sdl = `${description}type ${name} {\n${fields.join("\n")}\n}`;
        this.types.set(name, sdl);
        this.typeNames.add(name);
        return name;
    }

    buildInputObject(name: string, schema: any): string {
        const properties = schema?.properties ?? {};
        const fields: string[] = [];
        for (const [key, value] of Object.entries(properties)) {
            const fieldType = this.typeFor(value, `${name}${capitalize(key)}`, true);
            const required = !isOptionalProperty(schema, key);
            fields.push(`  ${sanitize(key)}: ${fieldType}${required ? "!" : ""}`);
        }
        const sdl = `input ${name} {\n${fields.join("\n")}\n}`;
        this.types.set(name, sdl);
        this.typeNames.add(name);
        return name;
    }

    buildEnum(name: string, schema: any, input: boolean): string {
        const typeName = sanitize(schema.title ?? name);
        if (!this.typeNames.has(typeName)) {
            const values = enumValues(schema).map(sanitize);
            this.types.set(typeName, `enum ${typeName} {\n${values.map(value => `  ${value}`).join("\n")}\n}`);
            this.typeNames.add(typeName);
        }
        return typeName;
    }

    argSDL(name: string, argument: GraphQLArgumentDefinition, operationHint: string): string {
        const type = this.typeFor(argument.schema, `${operationHint}${capitalize(name)}Input`, true);
        const required = argument.required !== false;
        const defaultPart = argument.defaultValue !== undefined
            ? ` = ${JSON.stringify(argument.defaultValue)}`
            : "";
        return `${sanitize(name)}: ${type}${required ? "!" : ""}${defaultPart}`;
    }

    snapshot(operations: GraphQLOperationDefinition[], types: GraphQLTypeDefinition[] = []): GraphQLSchemaSnapshot {
        for (const type of types) {
            this.registerType(type.name, type.schema, type.kind === "input" ? "input" : "object");
        }

        const queryFields: string[] = [];
        const mutationFields: string[] = [];
        const subscriptionFields: string[] = [];

        for (const operation of operations) {
            const args = Object.entries(operation.args ?? {});
            const returnType = operation.schema
                ? this.typeFor(operation.schema, `${capitalize(operation.name)}Result`)
                : "JSON";
            const argsSDL = args.length
                ? `(${args.map(([name, argument]) => this.argSDL(name, argument, capitalize(operation.name))).join(", ")})`
                : "";
            const description = operation.description
                ? `  """${operation.description.replace(/"""/g, '\\"\\"\\"')}"""\n`
                : "";
            const field = `${description}  ${sanitize(operation.name)}${argsSDL}: ${returnType}${operation.type === "subscription" ? "" : "!"}`;
            if (operation.type === "query") queryFields.push(field);
            else if (operation.type === "mutation") mutationFields.push(field);
            else subscriptionFields.push(field);
        }

        const blocks = [...this.types.values()];
        if (queryFields.length) blocks.push(`type Query {\n${queryFields.join("\n")}\n}`);
        if (mutationFields.length) blocks.push(`type Mutation {\n${mutationFields.join("\n")}\n}`);
        if (subscriptionFields.length) blocks.push(`type Subscription {\n${subscriptionFields.join("\n")}\n}`);

        const scalar = "scalar JSON";
        const sdl = [scalar, ...blocks].join("\n\n");
        const hash = createHash("sha256").update(sdl).digest("hex");
        return {
            sdl,
            hash,
            types: [...this.typeNames].sort(),
            operations: operations.map(operation => `${operation.type}:${operation.name}`).sort(),
        };
    }
}

/** Human-readable names for the manifest and CLI. */
export function operationSignature(operation: GraphQLOperationDefinition): string {
    const args = Object.entries(operation.args ?? {})
        .map(([name, argument]) => `${name}: ${scalarFor(argument.schema)}${argument.required !== false ? "!" : ""}`)
        .join(", ");
    return `${operation.type} ${operation.name}(${args})`;
}
