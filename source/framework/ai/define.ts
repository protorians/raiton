import type {AiProvider} from "../../types/ai.ts";
import {AiProviderRegistry} from "../../core/ai/provider-registry.ts";
import {AiError} from "../../core/ai/errors.ts";

/** Register a provider and return it unchanged. */
export function defineProvider(
    provider: AiProvider,
    options: {aliases?: string[]} = {},
): AiProvider {
    if (!provider?.name?.trim()) {
        throw new AiError("AI_PROVIDER_INVALID", "An AI provider must have a non-empty name");
    }
    if (typeof provider.chat !== "function") {
        throw new AiError("AI_PROVIDER_INVALID", `Provider "${provider.name}" must implement chat()`);
    }
    return AiProviderRegistry.register(provider, options);
}

export function useProvider(name?: string): AiProvider | undefined {
    return AiProviderRegistry.resolve(name);
}

export function providers(): AiProvider[] {
    return AiProviderRegistry.list();
}
