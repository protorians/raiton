import type { EventDefinition, EventContractInfoInterface } from "../../types/events.ts";

export interface EventRegistryEntry {
    definition: EventDefinition<any>;
    file?: string;
    line?: number;
    origin?: "scan" | "bridge" | "package";
    package?: string;
}

const GLOBAL_KEY = Symbol.for("raiton:event:registry");

interface EventRegistryStore {
    entries: Map<string, EventRegistryEntry>;
}

function store(): EventRegistryStore {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) {
        global[GLOBAL_KEY] = { entries: new Map<string, EventRegistryEntry>() } satisfies EventRegistryStore;
    }
    return global[GLOBAL_KEY] as EventRegistryStore;
}

export function eventKey(name: string, version: number): string {
    return `${name}@${version}`;
}

export function isEventDefinition(value: any): value is EventDefinition<any> {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        typeof value.name === "string" &&
        typeof value.version === "number" &&
        typeof value.create === "function" &&
        typeof value.parse === "function" &&
        typeof value.jsonSchema === "function"
    );
}

export function registerEventDefinition(
    definition: EventDefinition<any>,
    metadata: Omit<EventRegistryEntry, "definition"> = {},
): EventRegistryEntry {
    if (!isEventDefinition(definition)) {
        throw new TypeError("registerEventDefinition expects a value created by defineEvent()");
    }
    const key = eventKey(definition.name, definition.version);
    const existing = store().entries.get(key);
    const entry: EventRegistryEntry = {
        definition,
        ...((metadata.file ?? existing?.file) ? { file: metadata.file ?? existing?.file } : {}),
        ...((metadata.line ?? existing?.line) ? { line: metadata.line ?? existing?.line } : {}),
        ...((metadata.origin ?? existing?.origin) ? { origin: metadata.origin ?? existing?.origin } : {}),
        ...((metadata.package ?? existing?.package) ? { package: metadata.package ?? existing?.package } : {}),
    };
    store().entries.set(key, entry);
    return entry;
}

export function attachEventSource(
    definition: EventDefinition<any>,
    metadata: Omit<EventRegistryEntry, "definition">,
): EventRegistryEntry | undefined {
    if (!isEventDefinition(definition)) return undefined;
    return registerEventDefinition(definition, metadata);
}

export function getEventDefinition(name: string, version?: number): EventDefinition<any> | undefined {
    const entries = [...store().entries.values()];
    if (version !== undefined) {
        return entries.find((entry) => entry.definition.name === name && entry.definition.version === version)
            ?.definition;
    }
    return entries
        .filter((entry) => entry.definition.name === name)
        .sort((left, right) => right.definition.version - left.definition.version)[0]?.definition;
}

export function getEventEntry(name: string, version?: number): EventRegistryEntry | undefined {
    if (version !== undefined) {
        return store().entries.get(eventKey(name, version));
    }
    return [...store().entries.values()]
        .filter((entry) => entry.definition.name === name)
        .sort((left, right) => right.definition.version - left.definition.version)[0];
}

export function getEventEntries(): EventRegistryEntry[] {
    return [...store().entries.values()].sort((left, right) =>
        eventKey(left.definition.name, left.definition.version).localeCompare(
            eventKey(right.definition.name, right.definition.version),
        ),
    );
}

export function getEventDefinitions(): EventDefinition<any>[] {
    return getEventEntries().map((entry) => entry.definition);
}

export function getEventRegistry(): Map<string, EventRegistryEntry> {
    return store().entries;
}

export function unregisterEventDefinition(name: string, version?: number): boolean {
    if (version !== undefined) return store().entries.delete(eventKey(name, version));
    let removed = false;
    for (const [key, entry] of store().entries) {
        if (entry.definition.name === name) {
            store().entries.delete(key);
            removed = true;
        }
    }
    return removed;
}

export function clearEventRegistry(): void {
    store().entries.clear();
}

export function eventCatalogContracts(): EventContractInfoInterface[] {
    return getEventEntries().map((entry) => ({
        name: entry.definition.name,
        version: entry.definition.version,
        ...(entry.definition.description ? { description: entry.definition.description } : {}),
        payloadSchema: entry.definition.jsonSchema(),
        ...(entry.definition.metadataSchema ? { metadataSchema: entry.definition.metadataSchema as any } : {}),
        ...(entry.definition.examples?.length ? { examples: entry.definition.examples } : {}),
        ...(entry.file ? { file: entry.file } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        ...(entry.origin ? { origin: entry.origin } : {}),
        ...(entry.package ? { package: entry.package } : {}),
    }));
}
