import type { VaultConfig, VaultService } from "../../types/vault.ts";
import { createLocalVault, Vault } from "../../core/vault/vault.ts";
import { LocalKeyProvider } from "../../core/vault/local-provider.ts";

/**
 * Process-local vault registry. Applications may replace it with a KMS-backed
 * provider without changing call sites.
 */
export class VaultRuntime {
    protected static instance: VaultService | null = null;

    static use(vault: VaultService): VaultService {
        this.instance = vault;
        return vault;
    }

    static get(): VaultService {
        if (!this.instance) this.instance = createLocalVault();
        return this.instance;
    }

    static has(): boolean {
        return this.instance !== null;
    }

    static reset(): void {
        this.instance = null;
    }

    static async configureFromProject(): Promise<VaultService> {
        const { RaitonConfig } = await import("../../core/config/config.ts");
        const config = RaitonConfig.get("vault") ?? {};
        if (config.enabled === false) {
            return this.get();
        }
        if (config.provider && config.provider !== "local") {
            const registered = (globalThis as any)[Symbol.for("raiton:vault:providers")]?.get?.(config.provider);
            if (registered) return this.use(registered);
        }
        const vault = new Vault({
            provider: new LocalKeyProvider({
                masterKey: process.env[config.masterKeyEnv || "RAITON_VAULT_MASTER_KEY"],
                keyPrefix: config.keyPrefix,
            }),
            defaultKeyId: config.defaultKeyId,
        });
        return this.use(vault);
    }

    static registerProvider(name: string, provider: VaultService): void {
        const global = globalThis as any;
        const key = Symbol.for("raiton:vault:providers");
        global[key] ??= new Map();
        global[key].set(name, provider);
    }
}

export function createVault(config: VaultConfig = {}): Vault {
    return createLocalVault(config);
}
