import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { createPqcHarness, type PqcHarness } from "../source/framework/pqc/testing.ts";

let harness: PqcHarness | undefined;

async function withHarness(options: Parameters<typeof createPqcHarness>[0] = {}): Promise<PqcHarness> {
    harness = await createPqcHarness(options);
    return harness;
}

afterEach(async () => {
    await harness?.reset();
    harness = undefined;
});

describe("PQC legacy migration", () => {
    it("reads Vault AES-GCM envelopes only when allowLegacyDecrypt is enabled", async () => {
        const { pqc, vault } = await withHarness();
        const legacy = await vault.encrypt("legacy secret", { aad: "account:1" });

        expect(pqc.inspect(legacy).format).toBe("vault-aes-256-gcm");
        try {
            await pqc.decrypt(legacy, { aad: "account:1" });
            throw new Error("should have failed");
        } catch (error: any) {
            expect(error.code).toBe("PQC_LEGACY_DISABLED");
        }

        const enabled = await withHarness({ vault, config: { allowLegacyDecrypt: true } });
        expect(await enabled.pqc.decryptText(legacy, { aad: "account:1" })).toBe("legacy secret");
    });

    it("migrates a legacy envelope without modifying the source", async () => {
        const { pqc, vault } = await withHarness();
        const legacy = await vault.encrypt("migrate me", { aad: "tenant:7" });
        const snapshot = JSON.stringify(legacy);

        const result = await pqc.migrate(legacy, { aad: "tenant:7" });
        expect(result.status).toBe("migrated");
        expect(result.from).toBe("vault-aes-256-gcm");
        expect(result.to).toBe("pqc-envelope");
        expect(JSON.stringify(legacy)).toBe(snapshot);
        expect(await pqc.decryptText(result.envelope, { aad: "tenant:7" })).toBe("migrate me");
        expect(pqc.inspect(result.envelope).format).toBe("pqc-envelope");
    });

    it("preserves the AAD stored on the legacy envelope", async () => {
        const { pqc, vault } = await withHarness();
        const legacy = await vault.encrypt("with aad", { aad: "field:secret" });
        const result = await pqc.migrate(legacy);
        expect(await pqc.decryptText(result.envelope, { aad: "field:secret" })).toBe("with aad");
    });

    it("is idempotent on an existing PQC envelope", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("same");
        const result = await pqc.migrate(envelope);
        expect(result.status).toBe("unchanged");
        expect(result.envelope).toEqual(envelope);
    });

    it("aggregates batch failures by stable code while migrating the rest", async () => {
        const { pqc, vault } = await withHarness();
        const valid = await vault.encrypt("valid");
        const corrupted = { ...valid, ciphertext: valid.ciphertext.slice(0, -4) + "AAAA" };
        const result = await pqc.migrateMany([valid, corrupted, "not-an-envelope"]);
        expect(result.total).toBe(3);
        expect(result.migrated).toBe(1);
        expect(result.failed).toBe(2);
        expect(Object.keys(result.failures).length).toBeGreaterThan(0);
        expect(JSON.stringify(result)).not.toContain("valid");
    });

    it("does not change vault.decrypt behavior for legacy envelopes", async () => {
        const { pqc, vault } = await withHarness();
        const legacy = await vault.encrypt("classic", { aad: "a" });
        expect(await vault.decryptText(legacy, { aad: "a" })).toBe("classic");
        await pqc.migrate(legacy, { aad: "a" });
        expect(await vault.decryptText(legacy, { aad: "a" })).toBe("classic");
    });
});
