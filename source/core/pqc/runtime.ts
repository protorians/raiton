import type { PqcConfig, PqcDiagnostic, PqcHealth } from "../../types/pqc.ts";
import type { VaultService } from "../../types/vault.ts";
import { Injection } from "../injection/injection.ts";
import { PqcError, asPqcError } from "./errors.ts";
import { resolvePqcConfig } from "./config.ts";
import { PqcService } from "./service.ts";
import type { PqcProvider } from "./provider.ts";
import { resolvePqcProvider, registerPqcProvider, type PqcProviderFactory } from "./provider-registry.ts";
import { buildPqcDiagnostics } from "./diagnostics.ts";

const INJECTION_TOKEN = "PqcService";

export interface PqcConfigureOptions {
    vault?: VaultService;
    provider?: PqcProvider;
}

/**
 * Process-local PQC registry, owned by one application instance.
 *
 * `get()` is intentionally strict: an application that did not explicitly
 * configure PQC gets `PQC_DISABLED` rather than an implicit provider and key
 * lookup. This is what makes the disabled mode cost nothing.
 */
export class PqcRuntime {
    protected static instance: PqcService | null = null;
    protected static lastError: PqcError | null = null;
    protected static lastConfig: PqcConfig | null = null;

    static use(service: PqcService): PqcService {
        this.instance = service;
        this.lastError = null;
        Injection.setValue(INJECTION_TOKEN, service);
        return service;
    }

    static get(): PqcService {
        if (this.instance) return this.instance;
        if (this.lastError) throw this.lastError;
        throw new PqcError("PQC_DISABLED", "PQC is not configured for this application");
    }

    static has(): boolean {
        return this.instance !== null;
    }

    static error(): PqcError | null {
        return this.lastError;
    }

    /** Build an isolated service without registering it as the process runtime. */
    static async create(config: PqcConfig, options: PqcConfigureOptions = {}): Promise<PqcService> {
        const resolved = resolvePqcConfig(config);
        if (!resolved.enabled) {
            throw new PqcError("PQC_DISABLED", "Cannot create a PQC service when pqc.enabled is false");
        }
        const provider = options.provider ?? (await resolvePqcProvider(resolved.provider));
        const vault = options.vault ?? (await this.defaultVault());
        const service = new PqcService({ provider, vault, config: resolved });
        await service.ready();
        return service;
    }

    static async configure(config: PqcConfig, options: PqcConfigureOptions = {}): Promise<PqcService | null> {
        const resolved = resolvePqcConfig(config);
        if (!resolved.enabled) {
            await this.reset();
            return null;
        }
        try {
            const previous = this.instance;
            this.instance = null;
            if (previous) await previous.close().catch(() => undefined);
            const service = await this.create(resolved, options);
            this.instance = service;
            this.lastConfig = resolved;
            this.lastError = null;
            Injection.setValue(INJECTION_TOKEN, service);
            return service;
        } catch (error) {
            const pqcError = asPqcError(error, "PQC_PROVIDER_UNAVAILABLE");
            this.instance = null;
            this.lastError = pqcError;
            this.lastConfig = resolved;
            Injection.unregister(INJECTION_TOKEN);
            throw pqcError;
        }
    }

    static async configureFromProject(): Promise<PqcService | null> {
        const { RaitonConfig } = await import("../config/config.ts");
        const config = RaitonConfig.get("pqc");
        if (!config?.enabled) {
            await this.reset();
            return null;
        }
        return this.configure(config);
    }

    static async reset(): Promise<void> {
        const instance = this.instance;
        this.instance = null;
        this.lastError = null;
        this.lastConfig = null;
        try {
            Injection.unregister(INJECTION_TOKEN);
        } catch {
            // The container may not be initialised in a unit test.
        }
        if (instance) {
            await instance.close().catch(() => undefined);
        }
    }

    static async health(): Promise<PqcHealth> {
        if (this.instance) return this.instance.health();
        return {
            status: "down",
            enabled: Boolean(this.lastConfig?.enabled),
            provider: String(this.lastConfig?.provider ?? "auto"),
            schemes: [],
            signatures: [],
            keys: 0,
            reason: this.lastError?.message ?? "PQC is not configured",
            code: this.lastError?.code ?? "PQC_DISABLED",
        };
    }

    static async diagnostics(): Promise<PqcDiagnostic[]> {
        if (this.instance) return this.instance.diagnostics();
        return buildPqcDiagnostics({
            enabled: Boolean(this.lastConfig?.enabled),
            provider: String(this.lastConfig?.provider ?? "auto"),
            providerReady: false,
            ...(this.lastError
                ? { providerError: { code: this.lastError.code, message: this.lastError.message } }
                : {}),
            keys: 0,
            hasDefaultKeyId: Boolean(this.lastConfig?.defaultKeyId),
            enforceHybrid: Boolean(this.lastConfig?.enforceHybrid),
            allowLegacyDecrypt: Boolean(this.lastConfig?.allowLegacyDecrypt),
        });
    }

    static registerProvider(name: string, factory: PqcProviderFactory): void {
        registerPqcProvider(name, factory);
    }

    protected static async defaultVault(): Promise<VaultService> {
        // Reuse the Vault runtime and its provider instead of creating a second
        // key storage authority. The import is dynamic so a PQC-disabled app
        // never touches the vault initialisation path through this module.
        const { VaultRuntime } = await import("../../framework/vault/runtime.ts");
        return VaultRuntime.get();
    }
}
