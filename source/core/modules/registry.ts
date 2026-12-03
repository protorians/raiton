import type {ModuleDefinition} from "../../types/module.ts";
import {ModuleError} from "./errors.ts";

const GLOBAL_KEY = Symbol.for("raiton:module:registry");

interface ModuleRegistryStore {
    entries: Map<string, ModuleDefinition>;
}

function store(): ModuleRegistryStore {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) global[GLOBAL_KEY] = {entries: new Map()} satisfies ModuleRegistryStore;
    return global[GLOBAL_KEY] as ModuleRegistryStore;
}

export class ModuleRegistry {
    static register(definition: ModuleDefinition): ModuleDefinition {
        if (!definition?.name || !definition.name.trim()) {
            throw new ModuleError("MODULE_INVALID", "A module must have a non-empty name");
        }
        const existing = store().entries.get(definition.name);
        if (existing && existing !== definition) {
            // Hot reload replaces the definition instead of failing startup.
            store().entries.set(definition.name, definition);
            return definition;
        }
        store().entries.set(definition.name, definition);
        return definition;
    }

    static unregister(name: string): boolean {
        return store().entries.delete(name);
    }

    static get(name: string): ModuleDefinition | undefined {
        return store().entries.get(name);
    }

    static has(name: string): boolean {
        return store().entries.has(name);
    }

    static list(): ModuleDefinition[] {
        return [...store().entries.values()]
            .sort((left, right) => left.name.localeCompare(right.name));
    }

    static clear(): void {
        store().entries.clear();
    }
}
