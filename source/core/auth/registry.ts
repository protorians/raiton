import type { AuthRegistryEntryInterface, AuthStrategyInterface } from "../../types/auth.ts";

/**
 * Ordered strategy registry (spec 006 FR-003, FR-007).
 *
 * Names are unique and case-sensitive. Registering the same name twice is a
 * configuration error; hot reload uses `replace()` instead.
 */
export class AuthRegistry {
    private static _entries = new Map<string, AuthRegistryEntryInterface>();

    static get size(): number {
        return this._entries.size;
    }

    static has(name: string): boolean {
        return this._entries.has(name);
    }

    static get(name: string): AuthStrategyInterface | undefined {
        return this._entries.get(name)?.strategy;
    }

    static entry(name: string): AuthRegistryEntryInterface | undefined {
        return this._entries.get(name);
    }

    static register(
        strategy: AuthStrategyInterface,
        options: { file?: string; construct?: AuthRegistryEntryInterface["construct"] } = {},
    ): AuthRegistryEntryInterface {
        if (!strategy || typeof strategy.name !== "string" || !strategy.name.trim()) {
            throw new Error("An authentication strategy must declare a non-empty name.");
        }
        if (this._entries.has(strategy.name)) {
            throw new Error(
                `Duplicate authentication strategy "${strategy.name}". ` +
                    `Strategies are identified by name; rename one or disable it.`,
            );
        }
        const entry: AuthRegistryEntryInterface = {
            strategy,
            order: strategy.order ?? this._entries.size,
            enabled: strategy.enabled !== false,
            ...(options.file ? { file: options.file } : {}),
            ...(options.construct ? { construct: options.construct } : {}),
        };
        this._entries.set(strategy.name, entry);
        return entry;
    }

    /**
     * Hot reload path: swap the strategy behind the same name without ever
     * keeping the previous verifier or producing a duplicate entry.
     */
    static replace(strategy: AuthStrategyInterface, options: { file?: string } = {}): AuthRegistryEntryInterface {
        const previous = this._entries.get(strategy.name);
        const entry: AuthRegistryEntryInterface = {
            strategy,
            order: previous?.order ?? strategy.order ?? this._entries.size,
            enabled: strategy.enabled !== false,
            ...(options.file ? { file: options.file } : previous?.file ? { file: previous.file } : {}),
            ...(previous?.construct ? { construct: previous.construct } : {}),
        };
        this._entries.set(strategy.name, entry);
        return entry;
    }

    static remove(name: string): boolean {
        return this._entries.delete(name);
    }

    static enable(name: string): boolean {
        const entry = this._entries.get(name);
        if (!entry) return false;
        entry.enabled = true;
        return true;
    }

    static disable(name: string): boolean {
        const entry = this._entries.get(name);
        if (!entry) return false;
        entry.enabled = false;
        return true;
    }

    static list(includeDisabled = false): AuthStrategyInterface[] {
        return [...this._entries.values()]
            .filter((entry) => includeDisabled || entry.enabled)
            .sort((left, right) => left.order - right.order)
            .map((entry) => entry.strategy);
    }

    static entries(): AuthRegistryEntryInterface[] {
        return [...this._entries.values()].sort((left, right) => left.order - right.order);
    }

    static clear(): void {
        this._entries.clear();
    }
}
