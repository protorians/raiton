import type { ProjectManifest } from "./schema.ts";
import { flattenContractFields, type FlattenedContractField } from "../contracts/schema.ts";

export interface ContractChange {
    route: string;
    field: string;
    kind:
        | "route-removed"
        | "field-removed"
        | "field-added-required"
        | "field-type-changed"
        | "response-field-removed"
        | "response-field-added-required";
    message: string;
}

export interface ContractCheckResult {
    breaking: ContractChange[];
    checked: number;
    compatible: boolean;
}

interface RouteContractSnapshot {
    route: string;
    input: FlattenedContractField[];
    output: FlattenedContractField[];
}

function routeKey(method: string, path: string): string {
    return `${method.toUpperCase()} ${path}`;
}

function fromManifest(manifest: ProjectManifest): Map<string, RouteContractSnapshot> {
    const output = new Map<string, RouteContractSnapshot>();
    for (const route of manifest.routes) {
        output.set(routeKey(route.method, route.path), {
            route: routeKey(route.method, route.path),
            input: route.inputSchema ? flattenContractFields(route.inputSchema as any) : [],
            output: route.outputSchema ? flattenContractFields(route.outputSchema as any) : [],
        });
    }
    return output;
}

function fromOpenApi(document: any): Map<string, RouteContractSnapshot> {
    const output = new Map<string, RouteContractSnapshot>();
    for (const [path, item] of Object.entries(document?.paths ?? {})) {
        // OpenAPI templates use `{id}`; the manifest uses `:id`.
        const routePath = path.replace(/\{([A-Za-z0-9_]+)\}/g, ":$1");
        for (const [method, operation] of Object.entries((item ?? {}) as Record<string, any>)) {
            if (!["get", "post", "put", "patch", "delete", "options", "head", "trace"].includes(method)) continue;
            const op: any = operation;
            const requestSchema = dereference(mediaSchema(op?.requestBody?.content), document);
            const responseSchema = dereference(responseSchemaOf(op?.responses), document);
            output.set(routeKey(method, routePath), {
                route: routeKey(method, routePath),
                input: requestSchema ? flattenContractFields(requestSchema as any) : [],
                output: responseSchema ? flattenContractFields(responseSchema as any) : [],
            });
        }
    }
    return output;
}

function mediaSchema(content: any): any {
    if (!content || typeof content !== "object") return undefined;
    const key =
        Object.keys(content).find((type) => type === "application/json") ??
        Object.keys(content).find((type) => type.endsWith("+json") || type === "*/*");
    return key ? content[key]?.schema : undefined;
}

function responseSchemaOf(responses: any): any {
    if (!responses || typeof responses !== "object") return undefined;
    const keys = Object.keys(responses);
    const status =
        ["200", "201"].find((key) => keys.includes(key)) ?? keys.filter((key) => /^2\d\d$/.test(key)).sort()[0];
    return status ? mediaSchema(responses[status]?.content) : undefined;
}

/**
 * Resolve local `$ref`s so an OpenAPI baseline using `components.schemas` is
 * compared like an inline Raiton manifest. The chain is copied per branch so
 * sibling references to the same schema still resolve.
 */
function dereference(schema: any, document: any, seen = new Set<string>()): any {
    if (!schema || typeof schema !== "object") return schema;
    if (typeof schema.$ref === "string" && schema.$ref.startsWith("#/")) {
        if (seen.has(schema.$ref)) return { type: "object" };
        const target = schema.$ref
            .slice(2)
            .split("/")
            .reduce((value: any, key: string) => value?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], document);
        return dereference(target ?? { type: "object" }, document, new Set(seen).add(schema.$ref));
    }
    if (Array.isArray(schema)) return schema.map((item) => dereference(item, document, seen));
    const output: Record<string, any> = {};
    for (const [key, value] of Object.entries(schema)) {
        output[key] = dereference(value, document, seen);
    }
    return output;
}

export function snapshotFromBaseline(baseline: any): Map<string, RouteContractSnapshot> {
    if (baseline?.openapi) return fromOpenApi(baseline);
    if (Array.isArray(baseline?.routes)) return fromManifest(baseline as ProjectManifest);
    throw new Error("Unsupported baseline: expected an OpenAPI document or a Raiton manifest");
}

/**
 * Compare a current manifest to a baseline and report breaking changes with the
 * route and field responsible.
 */
export function checkContracts(manifest: ProjectManifest, baseline: any): ContractCheckResult {
    const current = fromManifest(manifest);
    const previous = snapshotFromBaseline(baseline);
    const breaking: ContractChange[] = [];

    for (const [route, before] of previous) {
        const after = current.get(route);
        if (!after) {
            breaking.push({
                route,
                field: "",
                kind: "route-removed",
                message: `Route ${route} was removed`,
            });
            continue;
        }

        compareFields(route, "input", before.input, after.input, breaking, "field");
        compareFields(route, "output", before.output, after.output, breaking, "response-field");
    }

    return {
        breaking,
        checked: current.size,
        compatible: breaking.length === 0,
    };
}

function compareFields(
    route: string,
    side: "input" | "output",
    before: FlattenedContractField[],
    after: FlattenedContractField[],
    breaking: ContractChange[],
    prefix: "field" | "response-field",
) {
    const afterMap = new Map(after.map((field) => [field.path, field]));
    const beforeMap = new Map(before.map((field) => [field.path, field]));

    for (const field of before) {
        const current = afterMap.get(field.path);
        if (!current) {
            breaking.push({
                route,
                field: field.path,
                kind: `${prefix}-removed` as ContractChange["kind"],
                message: `${side} field "${field.path}" was removed`,
            });
            continue;
        }
        if (current.type !== field.type) {
            breaking.push({
                route,
                field: field.path,
                kind: "field-type-changed",
                message: `${side} field "${field.path}" changed type from ${field.type ?? "unknown"} to ${current.type ?? "unknown"}`,
            });
        }
    }

    for (const field of after) {
        const existed = beforeMap.get(field.path);
        if (!existed && field.required) {
            breaking.push({
                route,
                field: field.path,
                kind: `${prefix}-added-required` as ContractChange["kind"],
                message: `required ${side} field "${field.path}" was added`,
            });
        }
    }
}
