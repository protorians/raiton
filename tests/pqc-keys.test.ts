import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { PqcRuntime } from "../source/core/pqc/runtime.ts";
import { resolvePqcConfig } from "../source/core/pqc/config.ts";
import { PqcService } from "../source/core/pqc/service.ts";
import { Vault } from "../source/core/vault/vault.ts";
import { LocalKeyProvider } from "../source/core/vault/local-provider.ts";
import { createPqcHarness, type PqcHarness } from "../source/framework/pqc/testing.ts";
import { Injection } from "../source/core/injection/injection.ts";

let harness: PqcHarness | undefined;

async function withHarness(options: Parameters<typeof createPqcHarness>[0] = {}): Promise<PqcHarness> {
    harness = await createPqcHarness(options);
    return harness;
}

async function codeOf(call: () => Promise<unknown>): Promise<string | undefined> {
    try {
        await call();
        return undefined;
    } catch (error: any) {
        return error?.code;
    }
}

afterEach(async () => {
    await harness?.reset();
    harness = undefined;
    Injection.unregister("PqcService");
});

describe("PQC key lifecycle", () => {
    it("generates a KEM key pair and records non-sensitive metadata", async () => {
        const { pqc } = await withHarness();
        const key = await pqc.generateKeyPair({ usage: "kem", algorithm: "ml-kem-768", keyId: "app-kem" });
        expect(key.id).toBe("app-kem");
        expect(key.version).toBe(1);
        expect(key.usage).toBe("kem");
        expect(key.algorithm).toBe("ml-kem-768");
        expect(key.status).toBe("active");
        expect(key.publicKey.length).toBeGreaterThan(0);

        const manifest = pqc.manifest();
        const entry = manifest.keys.find((item) => item.id === "app-kem")!;
        expect(entry.hasPublicKey).toBe(true);
        expect(JSON.stringify(manifest)).not.toContain(key.publicKey);
    });

    it("rotates keys while old envelopes stay decryptable", async () => {
        const { pqc } = await withHarness();
        const first = await pqc.encrypt("v1");
        const rotated = await pqc.rotate(first.keyId);
        expect(rotated.version).toBe(first.keyVersion + 1);
        expect(rotated.status).toBe("active");
        expect(await pqc.decryptText(first)).toBe("v1");

        const second = await pqc.encrypt("v2");
        expect(second.keyVersion).toBe(rotated.version);
        expect(await pqc.decryptText(second)).toBe("v2");

        const records = await pqc.records();
        const versionOne = records.find((item) => item.id === first.keyId && item.version === first.keyVersion)!;
        expect(versionOne.status).toBe("retired");
    });

    it("keeps retired keys readable while new encryption uses the active version", async () => {
        const { pqc } = await withHarness();
        const first = await pqc.encrypt("v1");
        const rotated = await pqc.rotate(first.keyId);
        expect(await pqc.decryptText(first)).toBe("v1");
        const next = await pqc.encrypt("v3", { keyId: first.keyId });
        expect(next.keyVersion).toBe(rotated.version);
        expect(await pqc.decryptText(next)).toBe("v3");
    });

    it("revokes a key for every operation", async () => {
        const { pqc } = await withHarness();
        const key = await pqc.generateKeyPair({ usage: "kem", algorithm: "ml-kem-768", keyId: "revoked" });
        const envelope = await pqc.encrypt("secret", { scheme: "ml-kem-768", keyId: key.id });
        await pqc.revoke(key.id, key.version);
        expect(await codeOf(() => pqc.decrypt(envelope))).toBe("PQC_KEY_REVOKED");
        expect(await codeOf(() => pqc.encrypt("x", { scheme: "ml-kem-768", keyId: key.id }))).toBe("PQC_KEY_REVOKED");
        expect(await codeOf(() => pqc.exportPublicKey({ keyId: key.id }))).toBe("PQC_KEY_REVOKED");
    });

    it("shreds secret material and keeps public verification keys", async () => {
        const { pqc } = await withHarness();
        const key = await pqc.generateKeyPair({ usage: "kem", algorithm: "ml-kem-768", keyId: "shred" });
        const envelope = await pqc.encrypt("secret", { scheme: "ml-kem-768", keyId: key.id });
        await pqc.shred(key.id, key.version);
        expect(await codeOf(() => pqc.decrypt(envelope))).toBe("PQC_KEY_DESTROYED");
        expect(await codeOf(() => pqc.encrypt("x", { scheme: "ml-kem-768", keyId: key.id }))).toBe("PQC_KEY_DESTROYED");
        const records = await pqc.records();
        const record = records.find((item) => item.id === key.id && item.version === key.version)!;
        expect(record.status).toBe("destroyed");
        expect(record.publicKey).toBeDefined();
    });

    it("creates a coherent envelope during concurrent rotation", async () => {
        const { pqc } = await withHarness();
        const first = await pqc.encrypt("v1");
        const [envelope] = await Promise.all([pqc.encrypt("during-rotation"), pqc.rotate(first.keyId)]);
        expect(envelope.keyVersion).toBeGreaterThanOrEqual(1);
        expect(await pqc.decryptText(envelope)).toBe("during-rotation");
    });

    it("isolates two applications configured in the same process", async () => {
        const vaultA = new Vault({ provider: new LocalKeyProvider({ masterKey: "a".repeat(32), keyPrefix: "a" }) });
        const vaultB = new Vault({ provider: new LocalKeyProvider({ masterKey: "b".repeat(32), keyPrefix: "b" }) });
        const config = resolvePqcConfig({ enabled: true, defaultKeyId: "isolated" });
        const a = await PqcRuntime.create(config, { vault: vaultA });
        const b = await PqcRuntime.create(config, { vault: vaultB });

        const envelope = await a.encrypt("only-a");
        expect(await a.decryptText(envelope)).toBe("only-a");
        expect(await codeOf(() => b.decrypt(envelope))).toBe("PQC_KEY_NOT_FOUND");
        expect(a.cachedRecords().length).toBe(1);
        expect(b.cachedRecords().length).toBe(0);
        await a.close();
        await b.close();
    });

    it("exposes health and metrics without plaintext, keys or AAD", async () => {
        const { pqc } = await withHarness();
        await pqc.encrypt("metric secret", { aad: "tenant:metrics" });
        const health = await pqc.health();
        expect(health.status).toBe("ok");
        expect(health.provider).toBe("noble");
        expect(health.keys).toBeGreaterThan(0);

        const metrics = pqc.metricsSnapshot();
        const serialized = JSON.stringify(metrics);
        expect(serialized).toContain("encrypt|hybrid-x25519-ml-kem-768|x25519+ml-kem-768|ok");
        expect(serialized).not.toContain("metric secret");
        expect(serialized).not.toContain("tenant:metrics");
        expect(serialized).not.toContain("private");
    });

    it("registers the service in the injection container", async () => {
        const { pqc } = await withHarness();
        const resolved = Injection.get<PqcService>("PqcService");
        expect(resolved).toBe(pqc);
    });

    it("replaces providers and services across repeated reloads", async () => {
        for (let index = 0; index < 30; index++) {
            const vault = new Vault({
                provider: new LocalKeyProvider({
                    masterKey: `reload-${index}-key-at-least-32-chars`,
                    keyPrefix: "reload",
                }),
            });
            await PqcRuntime.configure({ enabled: true, defaultKeyId: "reload" }, { vault });
            expect(PqcRuntime.has()).toBe(true);
            await PqcRuntime.get().encrypt("reload");
        }
        const before = PqcRuntime.get();
        await PqcRuntime.configure(
            {
                enabled: true,
                defaultKeyId: "reload",
            },
            {
                vault: new Vault({
                    provider: new LocalKeyProvider({ masterKey: "replacement-key-at-least-32-chars" }),
                }),
            },
        );
        expect(PqcRuntime.get()).not.toBe(before);
        await PqcRuntime.reset();
        expect(PqcRuntime.has()).toBe(false);
    });
});
