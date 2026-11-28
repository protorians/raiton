import type {ProjectManifest} from "./schema.ts";

export interface EventSchemaChange {
    event: string;
    path: string;
    kind:
        | "contract-removed"
        | "version-removed"
        | "description-changed"
        | "field-removed"
        | "field-added-required"
        | "type-changed"
        | "enum-reduced"
        | "format-changed"
        | "constraint-tightened";
    breaking: boolean;
    message: string;
}

export interface EventContractCheckResult {
    status: "compatible" | "breaking";
    checked: number;
    changes: EventSchemaChange[];
}

interface EventSnapshot {
    name: string;
    version: number;
    description?: string;
    payloadSchema?: any;
    metadataSchema?: any;
}

function contractsFromManifest(document: any): Map<string, EventSnapshot> {
    const output = new Map<string, EventSnapshot>();
    const events = document?.events ?? document;
    for (const contract of events?.contracts ?? []) {
        if (!contract || typeof contract.name !== "string" || typeof contract.version !== "number") continue;
        output.set(`${contract.name}@${contract.version}`, contract);
    }
    return output;
}

function typeOf(schema: any): string | undefined {
    if (!schema) return undefined;
    if (Array.isArray(schema.type)) return schema.type.join("|");
    return schema.type;
}

function compareSchema(
    event: string,
    path: string,
    before: any,
    after: any,
    changes: EventSchemaChange[],
): void {
    if (!before || !after) return;

    const beforeType = typeOf(before);
    const afterType = typeOf(after);
    if (beforeType && afterType && beforeType !== afterType) {
        changes.push({
            event,
            path,
            kind: "type-changed",
            breaking: true,
            message: `${beforeType} → ${afterType}`,
        });
        return;
    }

    if (before.format && after.format && before.format !== after.format) {
        changes.push({
            event,
            path,
            kind: "format-changed",
            breaking: true,
            message: `${before.format} → ${after.format}`,
        });
    }

    if (Array.isArray(before.enum) && Array.isArray(after.enum)) {
        const removed = before.enum.filter((value: any) => !after.enum.includes(value));
        if (removed.length) {
            changes.push({
                event,
                path,
                kind: "enum-reduced",
                breaking: true,
                message: `removed enum value(s): ${removed.map((value: any) => JSON.stringify(value)).join(", ")}`,
            });
        }
    }

    const tighten = (key: string, higherIsTighter: boolean) => {
        if (typeof before[key] !== "number" || typeof after[key] !== "number") return;
        const tightened = higherIsTighter ? after[key] > before[key] : after[key] < before[key];
        if (tightened) {
            changes.push({
                event,
                path,
                kind: "constraint-tightened",
                breaking: true,
                message: `${key} ${before[key]} → ${after[key]}`,
            });
        }
    };
    tighten("minLength", true);
    tighten("maxLength", false);
    tighten("minimum", true);
    tighten("maximum", false);
    tighten("minItems", true);
    tighten("maxItems", false);

    if (before.pattern && after.pattern && before.pattern !== after.pattern) {
        changes.push({
            event,
            path,
            kind: "constraint-tightened",
            breaking: true,
            message: `pattern ${before.pattern} → ${after.pattern}`,
        });
    }

    if (before.type === "object" || before.properties) {
        const beforeProperties = before.properties ?? {};
        const afterProperties = after.properties ?? {};
        const beforeRequired = new Set<string>(before.required ?? []);
        const afterRequired = new Set<string>(after.required ?? []);

        for (const key of Object.keys(beforeProperties)) {
            const childPath = path ? `${path}/${key}` : `/${key}`;
            if (!(key in afterProperties)) {
                changes.push({
                    event,
                    path: childPath,
                    kind: "field-removed",
                    breaking: true,
                    message: `field "${key}" was removed`,
                });
                continue;
            }
            compareSchema(event, childPath, beforeProperties[key], afterProperties[key], changes);
        }

        for (const key of Object.keys(afterProperties)) {
            if (key in beforeProperties) continue;
            if (afterRequired.has(key)) {
                const childPath = path ? `${path}/${key}` : `/${key}`;
                changes.push({
                    event,
                    path: childPath,
                    kind: "field-added-required",
                    breaking: true,
                    message: `required field "${key}" was added`,
                });
            }
        }

        for (const key of beforeRequired) {
            if (!afterRequired.has(key) && key in afterProperties) {
                // A field becoming optional is compatible.
            }
        }
    }

    if (before.items && after.items) {
        compareSchema(event, `${path}[]`, before.items, after.items, changes);
    }
}

/**
 * Compare the event contracts of a manifest to a previous baseline. Removed
 * fields, type changes, required additions, reduced enums and tightened
 * constraints are reported as breaking.
 */
export function checkEventContracts(manifest: ProjectManifest, baseline: any): EventContractCheckResult {
    const current = contractsFromManifest(manifest);
    const previous = contractsFromManifest(baseline);
    const changes: EventSchemaChange[] = [];

    for (const [key, before] of previous) {
        const after = current.get(key);
        if (!after) {
            changes.push({
                event: key,
                path: "",
                kind: "contract-removed",
                breaking: true,
                message: `Event contract ${key} was removed`,
            });
            continue;
        }
        if (before.description !== after.description && before.description) {
            changes.push({
                event: key,
                path: "",
                kind: "description-changed",
                breaking: false,
                message: "description changed",
            });
        }
        compareSchema(key, "", before.payloadSchema, after.payloadSchema, changes);
        if (before.metadataSchema || after.metadataSchema) {
            compareSchema(key, "/metadata", before.metadataSchema, after.metadataSchema, changes);
        }
    }

    return {
        status: changes.some(change => change.breaking) ? "breaking" : "compatible",
        checked: current.size,
        changes,
    };
}
