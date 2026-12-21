import type { PqcConfig } from "../../types/pqc.ts";
import type { VaultService } from "../../types/vault.ts";
import { Vault } from "../../core/vault/vault.ts";
import { LocalKeyProvider } from "../../core/vault/local-provider.ts";
import { NoblePqcProvider } from "../../core/pqc/noble-provider.ts";
import type { PqcProvider } from "../../core/pqc/provider.ts";
import { resolvePqcConfig } from "../../core/pqc/config.ts";
import { PqcService } from "../../core/pqc/service.ts";
import { PqcRuntime } from "../../core/pqc/runtime.ts";

export interface PqcHarnessOptions {
    config?: PqcConfig;
    vault?: VaultService;
    provider?: PqcProvider;
    masterKey?: string;
}

export interface PqcHarness {
    pqc: PqcService;
    vault: VaultService;
    reset(): Promise<void>;
}

/** Deterministic local PQC harness for tests and non-HTTP workers. */
export async function createPqcHarness(options: PqcHarnessOptions = {}): Promise<PqcHarness> {
    const vault =
        options.vault ??
        new Vault({
            provider: new LocalKeyProvider({
                masterKey: options.masterKey ?? "test-pqc-master-key-at-least-32-chars",
                keyPrefix: "test-pqc",
            }),
        });
    const config = resolvePqcConfig({
        enabled: true,
        defaultKeyId: "test-pqc",
        ...options.config,
    });
    const pqc = new PqcService({
        provider: options.provider ?? new NoblePqcProvider(),
        vault,
        config,
    });
    await pqc.ready();
    PqcRuntime.use(pqc);
    return {
        pqc,
        vault,
        async reset() {
            await PqcRuntime.reset();
        },
    };
}
