import { Vault } from "../../core/vault/vault.ts";
import { LocalKeyProvider } from "../../core/vault/local-provider.ts";

export interface VaultHarness {
    vault: Vault;
    reset(): void;
}

/** Deterministic local vault for tests. */
export function createVaultHarness(masterKey = "test-master-key-at-least-32-characters"): VaultHarness {
    return {
        vault: new Vault({
            provider: new LocalKeyProvider({ masterKey, keyPrefix: "test" }),
        }),
        reset() {
            // LocalKeyProvider is in-memory; a new harness is the reset.
        },
    };
}
