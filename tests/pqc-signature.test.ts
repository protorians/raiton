import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { createPqcHarness, type PqcHarness } from "../source/framework/pqc/testing.ts";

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
});

describe("PQC signatures", () => {
    it("signs and verifies with ML-DSA-65 by default", async () => {
        const { pqc } = await withHarness();
        const signature = await pqc.sign("payload");
        expect(signature.v).toBe(1);
        expect(signature.kind).toBe("pqc-signature");
        expect(signature.algorithm).toBe("ml-dsa-65");
        expect(signature.keyId).toContain("signature");
        expect(signature.keyVersion).toBe(1);
        expect(await pqc.verify("payload", signature)).toBe(true);
        expect(await pqc.verify("tampered", signature)).toBe(false);
        expect(pqc.inspect(signature)).toMatchObject({
            format: "pqc-signature",
            version: 1,
            algorithm: "ml-dsa-65",
        });
    });

    it("rejects a signature from another message, key or algorithm", async () => {
        const { pqc } = await withHarness();
        const left = await pqc.generateKeyPair({ usage: "signature", algorithm: "ml-dsa-65", keyId: "sig-left" });
        const right = await pqc.generateKeyPair({ usage: "signature", algorithm: "ml-dsa-65", keyId: "sig-right" });
        const signature = await pqc.sign("payload", { keyId: left.id });
        expect(await pqc.verify("payload", signature, { keyId: left.id })).toBe(true);
        expect(await pqc.verify("other", signature, { keyId: left.id })).toBe(false);
        expect(await pqc.verify("payload", signature, { keyId: right.id })).toBe(false);
    });

    it("verifies with an exported public key in another service", async () => {
        const { pqc } = await withHarness();
        const signature = await pqc.sign("payload");
        const exported = await pqc.exportPublicKey({ keyId: signature.keyId });
        expect(exported.algorithm).toBe("ml-dsa-65");
        expect(await pqc.verify("payload", signature, { publicKey: exported.publicKey })).toBe(true);
        expect(await pqc.verify("tampered", signature, { publicKey: exported.publicKey })).toBe(false);
        expect(await codeOf(() => pqc.verify("payload", signature, { publicKey: "AAAA" }))).toBe(
            "PQC_PUBLIC_KEY_INVALID",
        );
    });

    it("returns a typed error for malformed signatures", async () => {
        const { pqc } = await withHarness();
        const signature = await pqc.sign("payload");
        expect(await codeOf(() => pqc.verify("payload", { ...signature, signature: "AAAA" }))).toBe(
            "PQC_SIGNATURE_MALFORMED",
        );
        expect(await codeOf(() => pqc.verify("payload", { ...signature, algorithm: "unknown" }))).toBe(
            "PQC_UNKNOWN_ALGORITHM",
        );
        expect(await codeOf(() => pqc.verify("payload", "not-json"))).toBe("PQC_SIGNATURE_MALFORMED");
    });

    it("supports SLH-DSA-SHA2-128s", async () => {
        const { pqc } = await withHarness();
        const key = await pqc.generateKeyPair({
            usage: "signature",
            algorithm: "slh-dsa-sha2-128s",
            keyId: "slh",
        });
        expect(key.algorithm).toBe("slh-dsa-sha2-128s");
        const signature = await pqc.sign("hash based", { algorithm: "slh-dsa-sha2-128s", keyId: key.id });
        expect(signature.algorithm).toBe("slh-dsa-sha2-128s");
        expect(await pqc.verify("hash based", signature, { keyId: key.id })).toBe(true);
        expect(await pqc.verify("hash based!", signature, { keyId: key.id })).toBe(false);
    }, 30_000);

    it("refuses cross usage before producing cryptography", async () => {
        const { pqc } = await withHarness();
        const kem = await pqc.generateKeyPair({ usage: "kem", algorithm: "ml-kem-768", keyId: "kem-cross" });
        const sig = await pqc.generateKeyPair({ usage: "signature", algorithm: "ml-dsa-65", keyId: "sig-cross" });
        expect(await codeOf(() => pqc.sign("x", { keyId: kem.id }))).toBe("PQC_KEY_USAGE_MISMATCH");
        expect(await codeOf(() => pqc.encrypt("x", { keyId: sig.id }))).toBe("PQC_KEY_USAGE_MISMATCH");
    });

    it("keeps a destroyed signature public key usable for historical verification", async () => {
        const { pqc } = await withHarness();
        const key = await pqc.generateKeyPair({ usage: "signature", algorithm: "ml-dsa-65", keyId: "sig-shred" });
        const signature = await pqc.sign("historical", { keyId: key.id });
        await pqc.shred(key.id);
        expect(await pqc.verify("historical", signature, { keyId: key.id })).toBe(true);
        expect(await codeOf(() => pqc.sign("new", { keyId: key.id }))).toBe("PQC_KEY_DESTROYED");
    });
});
