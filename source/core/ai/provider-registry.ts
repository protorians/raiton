import type { AiProvider, AiProviderRegistration } from "../../types/ai.ts";
import { AiError } from "./errors.ts";

const GLOBAL_KEY = Symbol.for("raiton:ai:providers");

interface ProviderStore {
    entries: Map<string, AiProviderRegistration>;
}

function store(): ProviderStore {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) global[GLOBAL_KEY] = { entries: new Map() } satisfies ProviderStore;
    return global[GLOBAL_KEY] as ProviderStore;
}

export class AiProviderRegistry {
    static register(provider: AiProvider, options: { aliases?: string[] } = {}): AiProvider {
        if (!provider?.name?.trim()) {
            throw new AiError("AI_PROVIDER_INVALID", "An AI provider must have a non-empty name");
        }
        const registration: AiProviderRegistration = {
            provider,
            aliases: options.aliases,
        };
        store().entries.set(provider.name, registration);
        for (const alias of options.aliases ?? []) {
            store().entries.set(alias, registration);
        }
        return provider;
    }

    static get(name: string): AiProvider | undefined {
        return store().entries.get(name)?.provider;
    }

    static resolve(name?: string): AiProvider | undefined {
        if (name) return this.get(name);
        const first = this.list()[0];
        return first;
    }

    static list(): AiProvider[] {
        const seen = new Set<AiProvider>();
        const output: AiProvider[] = [];
        for (const registration of store().entries.values()) {
            if (seen.has(registration.provider)) continue;
            seen.add(registration.provider);
            output.push(registration.provider);
        }
        return output.sort((left, right) => left.name.localeCompare(right.name));
    }

    static unregister(name: string): boolean {
        const registration = store().entries.get(name);
        if (!registration) return false;
        for (const [key, value] of store().entries) {
            if (value === registration) store().entries.delete(key);
        }
        return true;
    }

    static clear(): void {
        store().entries.clear();
    }
}
