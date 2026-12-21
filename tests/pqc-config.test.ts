import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { validateConfig, getConfigJsonSchema } from "../source/core/config/schema.ts";
import { resolvePqcConfig } from "../source/core/pqc/config.ts";
import { PqcRuntime } from "../source/core/pqc/runtime.ts";
import { NoblePqcProvider } from "../source/core/pqc/noble-provider.ts";
import { Vault } from "../source/core/vault/vault.ts";
import { LocalKeyProvider } from "../source/core/vault/local-provider.ts";
import { PQC_SCHEME_IDS, PQC_SIGNATURE_ALGORITHMS } from "../source/core/pqc/constants.ts";

afterEach(async () => {
    await PqcRuntime.reset();
});

describe("PQC configuration", () => {
    it("is disabled by default", () => {
        const config = resolvePqcConfig(undefined);
        expect(config.enabled).toBe(false);
        expect(config.defaultScheme).toBe("hybrid-x25519-ml-kem-768");
        expect(config.defaultSignature).toBe("ml-dsa-65");
        expect(config.enforceHybrid).toBe(false);
        expect(config.allowLegacyDecrypt).toBe(false);
    });

    it("accepts a valid pqc configuration", () => {
        const result = validateConfig({
            rootDir: "./source",
            pqc: {
                enabled: true,
                provider: "auto",
                defaultScheme: "hybrid-x25519-ml-kem-768",
                defaultSignature: "ml-dsa-65",
                enforceHybrid: true,
                allowLegacyDecrypt: true,
                defaultKeyId: "app-pqc",
                maxPayloadBytes: 1024,
            },
        });
        expect(result.valid).toBe(true);
    });

    it("rejects an unknown scheme with the supported list", () => {
        const result = validateConfig({ rootDir: "./source", pqc: { defaultScheme: "rsa-2048" } });
        expect(result.valid).toBe(false);
        const error = result.errors.find((item) => item.field === "pqc.defaultScheme")!;
        expect(error.message).toContain(PQC_SCHEME_IDS[0]);
    });

    it("rejects an unknown signature algorithm with the supported list", () => {
        const result = validateConfig({ rootDir: "./source", pqc: { defaultSignature: "ecdsa" } });
        expect(result.valid).toBe(false);
        const error = result.errors.find((item) => item.field === "pqc.defaultSignature")!;
        expect(error.message).toContain(PQC_SIGNATURE_ALGORITHMS[0]);
    });

    it("rejects invalid payload limits and non-boolean flags", () => {
        const result = validateConfig({
            rootDir: "./source",
            pqc: { enabled: "yes", enforceHybrid: "no", maxPayloadBytes: 0 },
        });
        expect(result.valid).toBe(false);
        expect(result.errors.map((error) => error.field)).toEqual(
            expect.arrayContaining(["pqc.enabled", "pqc.enforceHybrid", "pqc.maxPayloadBytes"]),
        );
    });

    it("publishes the pqc section in the JSON schema", () => {
        const schema = getConfigJsonSchema();
        expect(schema.properties.pqc).toBeDefined();
        expect(schema.properties.pqc.properties.defaultScheme.enum).toEqual(PQC_SCHEME_IDS);
    });

    it("does nothing when disabled: no provider, no key lookup, strict get() error", async () => {
        const provider = new NoblePqcProvider();
        expect(provider.capabilities().kem).toEqual(["x25519"]);
        const result = await PqcRuntime.configure({ enabled: false });
        expect(result).toBeNull();
        expect(PqcRuntime.has()).toBe(false);
        try {
            PqcRuntime.get();
            throw new Error("should have failed");
        } catch (error: any) {
            expect(error.code).toBe("PQC_DISABLED");
        }
    });

    it("becomes available after explicit configuration", async () => {
        const vault = new Vault({
            provider: new LocalKeyProvider({ masterKey: "config-key-at-least-32-characters", keyPrefix: "config" }),
        });
        const service = await PqcRuntime.configure(
            {
                enabled: true,
                defaultKeyId: "configured",
                maxPayloadBytes: 256,
            },
            { vault },
        );
        expect(service).not.toBeNull();
        expect(PqcRuntime.has()).toBe(true);
        expect(PqcRuntime.get()).toBe(service!);
        expect((await PqcRuntime.get().encrypt("ok")).keyId).toBe("configured");
    });

    it("rejects creating a service while disabled", async () => {
        try {
            await PqcRuntime.create({ enabled: false });
            throw new Error("should have failed");
        } catch (error: any) {
            expect(error.code).toBe("PQC_DISABLED");
        }
    });
});
