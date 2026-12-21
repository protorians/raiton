import type { KitDefinition } from "../../types/kit.ts";
import { KitError } from "./errors.ts";

const GLOBAL_KEY = Symbol.for("raiton:kit:registry");

interface KitStore {
    entries: Map<string, KitDefinition>;
}

function store(): KitStore {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) global[GLOBAL_KEY] = { entries: new Map() } satisfies KitStore;
    return global[GLOBAL_KEY] as KitStore;
}

export class KitRegistry {
    static register(definition: KitDefinition): KitDefinition {
        if (!definition?.name?.trim()) {
            throw new KitError("KIT_INVALID", "A kit must have a non-empty name");
        }
        store().entries.set(definition.name, definition);
        return definition;
    }

    static get(name: string): KitDefinition | undefined {
        return store().entries.get(name);
    }

    static has(name: string): boolean {
        return store().entries.has(name);
    }

    static list(): KitDefinition[] {
        return [...store().entries.values()].sort((left, right) => left.name.localeCompare(right.name));
    }

    static unregister(name: string): boolean {
        return store().entries.delete(name);
    }

    static clear(): void {
        store().entries.clear();
    }
}
