import type {PqcProvider} from "./provider.ts";
import {PqcError} from "./errors.ts";
import {NoblePqcProvider} from "./noble-provider.ts";
import {WebCryptoPqcProvider} from "./web-crypto-provider.ts";

const REGISTRY_SYMBOL = Symbol.for("raiton:pqc:providers");

export type PqcProviderFactory = () => PqcProvider | Promise<PqcProvider>;

function registry(): Map<string, PqcProviderFactory> {
    const global = globalThis as any;
    global[REGISTRY_SYMBOL] ??= new Map<string, PqcProviderFactory>();
    return global[REGISTRY_SYMBOL] as Map<string, PqcProviderFactory>;
}

/** Register an application-specific provider (KMS, HSM, audited package). */
export function registerPqcProvider(name: string, factory: PqcProviderFactory): void {
    if (!name?.trim()) throw new PqcError("PQC_CONFIG_INVALID", "A PQC provider name is required");
    registry().set(name, factory);
}

export function unregisterPqcProvider(name: string): void {
    registry().delete(name);
}

export function listPqcProviders(): string[] {
    return [...registry().keys()].sort();
}

async function instantiate(factory: PqcProviderFactory): Promise<PqcProvider> {
    const provider = await factory();
    if (!provider || typeof provider.capabilities !== "function") {
        throw new PqcError("PQC_PROVIDER_UNAVAILABLE", "The selected PQC provider is invalid");
    }
    await provider.ready?.();
    return provider;
}

/**
 * Resolve `auto`, `webcrypto`, `noble` or a registered provider.
 *
 * `auto` prefers native WebCrypto when it exposes the default algorithms and
 * otherwise falls back to the audited optional package. It never silently
 * degrades to a classic algorithm.
 */
export async function resolvePqcProvider(name = "auto"): Promise<PqcProvider> {
    const normalized = (name || "auto").toLowerCase();

    if (normalized === "auto") {
        const webcrypto = await instantiate(() => new WebCryptoPqcProvider());
        const capabilities = webcrypto.capabilities();
        if (capabilities.kem.includes("x25519+ml-kem-768")
            && capabilities.signature.includes("ml-dsa-65")) {
            return webcrypto;
        }
        await webcrypto.close?.();
        try {
            return await instantiate(() => new NoblePqcProvider());
        } catch (error) {
            throw new PqcError(
                "PQC_DEPENDENCY_MISSING",
                "No native post-quantum provider is available and the optional audited package is missing",
                {
                    cause: error,
                    details: {
                        action: 'Install the optional dependency with `bun add @noble/post-quantum` (or set pqc.provider).',
                    },
                },
            );
        }
    }

    if (normalized === "webcrypto") {
        const provider = await instantiate(() => new WebCryptoPqcProvider());
        const capabilities = provider.capabilities();
        if (!capabilities.kem.includes("x25519+ml-kem-768")) {
            throw new PqcError(
                "PQC_ALGORITHM_UNAVAILABLE",
                "WebCrypto on this runtime does not expose post-quantum algorithms",
                {details: {provider: "webcrypto", action: "Use pqc.provider: 'auto' or 'noble'."}},
            );
        }
        return provider;
    }

    if (normalized === "noble") {
        return instantiate(() => new NoblePqcProvider());
    }

    const factory = registry().get(name) ?? registry().get(normalized);
    if (!factory) {
        throw new PqcError("PQC_PROVIDER_UNAVAILABLE", `Unknown PQC provider "${name}"`, {
            details: {
                supported: ["auto", "webcrypto", "noble", ...listPqcProviders()],
            },
        });
    }
    return instantiate(factory);
}
