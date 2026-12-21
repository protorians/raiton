import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { createPqcHarness, type PqcHarness } from "../source/framework/pqc/testing.ts";
import { PqcService } from "../source/core/pqc/service.ts";
import { resolvePqcConfig } from "../source/core/pqc/config.ts";
import { t } from "../source/contracts/typebox.ts";
import { PqcError } from "../source/core/pqc/errors.ts";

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

describe("PQC envelope", () => {
    it("encrypts and decrypts strings, bytes and empty payloads", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("secret payload", { aad: "tenant:42" });
        expect(envelope.v).toBe(1);
        expect(envelope.kind).toBe("pqc-envelope");
        expect(envelope.scheme).toBe("hybrid-x25519-ml-kem-768");
        expect(envelope.kem).toBe("x25519+ml-kem-768");
        expect(envelope.dem).toBe("aes-256-gcm");
        expect(envelope.keyId).toBe("test-pqc");
        expect(envelope.keyVersion).toBe(1);
        expect(envelope.encapsulation.length).toBeGreaterThan(0);
        expect(envelope.ciphertext).not.toContain("secret");
        expect(await pqc.decryptText(envelope, { aad: "tenant:42" })).toBe("secret payload");

        const bytes = new Uint8Array([0, 1, 2, 255]);
        const binary = await pqc.encrypt(bytes);
        expect(Array.from(await pqc.decrypt(binary))).toEqual(Array.from(bytes));

        const empty = await pqc.encrypt(new Uint8Array());
        expect(Array.from(await pqc.decrypt(empty))).toEqual([]);
    });

    it("fails closed on a different AAD and never returns a plaintext prefix", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("tenant secret", { aad: "tenant:42" });

        expect(await codeOf(() => pqc.decrypt(envelope, { aad: "tenant:43" }))).toBe("PQC_AAD_MISMATCH");
        expect(await codeOf(() => pqc.decrypt(envelope))).toBe("PQC_AAD_MISMATCH");
        expect(await codeOf(() => pqc.decrypt(envelope, { aad: "tenant:42:extra" }))).toBe("PQC_AAD_MISMATCH");
    });

    it("rejects every tampered component", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("tamper me", { aad: "aad" });
        const mutations: Array<Partial<typeof envelope>> = [
            { ciphertext: envelope.ciphertext.slice(0, -2) + "AA" },
            { tag: envelope.tag.slice(0, -2) + "AA" },
            { nonce: envelope.nonce.slice(0, -2) + "AA" },
            { encapsulation: envelope.encapsulation.slice(0, -2) + "AA" },
            { keyId: "another" },
            { keyVersion: 99 },
        ];
        for (const mutation of mutations) {
            const code = await codeOf(() => pqc.decrypt({ ...envelope, ...mutation }, { aad: "aad" }));
            expect(code, JSON.stringify(mutation)).toBeDefined();
            expect(["PQC_DECRYPT_FAILED", "PQC_KEY_NOT_FOUND", "PQC_ENVELOPE_INVALID"]).toContain(code!);
        }
    });

    it("uses a fresh nonce and encapsulation for every encryption", async () => {
        const { pqc } = await withHarness();
        const left = await pqc.encrypt("same");
        const right = await pqc.encrypt("same");
        expect(left.nonce).not.toBe(right.nonce);
        expect(left.encapsulation).not.toBe(right.encapsulation);
        expect(left.ciphertext).not.toBe(right.ciphertext);
    });

    it("supports an explicit pure ML-KEM scheme", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("pure", { scheme: "ml-kem-768" });
        expect(envelope.scheme).toBe("ml-kem-768");
        expect(envelope.kem).toBe("ml-kem-768");
        expect(await pqc.decryptText(envelope)).toBe("pure");
    });

    it("enforces the hybrid policy on encryption and decryption", async () => {
        const { pqc, vault } = await withHarness();
        const pure = await pqc.encrypt("pure", { scheme: "ml-kem-768" });
        const strict = new PqcService({
            provider: pqc.provider,
            vault,
            config: resolvePqcConfig({ enabled: true, enforceHybrid: true, defaultKeyId: "test-pqc" }),
        });
        expect(await codeOf(() => strict.encrypt("x", { scheme: "ml-kem-768" }))).toBe("PQC_HYBRID_ENFORCED");
        expect(await codeOf(() => strict.decrypt(pure))).toBe("PQC_HYBRID_ENFORCED");
    });

    it("refuses payloads above maxPayloadBytes before encryption", async () => {
        const { pqc } = await withHarness({ config: { maxPayloadBytes: 8 } });
        expect(await codeOf(() => pqc.encrypt("123456789"))).toBe("PQC_PAYLOAD_TOO_LARGE");
        const allowed = await pqc.encrypt("12345678");
        expect(await pqc.decryptText(allowed)).toBe("12345678");
    });

    it("seals and opens JSON values with an optional TypeBox contract", async () => {
        const { pqc } = await withHarness();
        const value = { id: 1, token: "x", nested: { ok: true } };
        const sealed = await pqc.seal(value, { aad: "job:1" });
        expect(await pqc.open(sealed, { aad: "job:1" })).toEqual(value);

        const contract = t.object({ id: t.number(), token: t.string() });
        expect(await pqc.open(sealed, { aad: "job:1", contract })).toEqual(value);

        const strict = t.object({ id: t.number() }, { additionalProperties: false });
        expect(await codeOf(() => pqc.open(sealed, { aad: "job:1", contract: strict }))).toBe(
            "PQC_CONTRACT_VALIDATION_FAILED",
        );
    });

    it("refuses non-JSON values in seal", async () => {
        const { pqc } = await withHarness();
        expect(await codeOf(() => pqc.seal({ value: Number.NaN }))).toBe("PQC_SERIALIZATION_FAILED");
        expect(await codeOf(() => pqc.seal({ value: BigInt(1) }))).toBe("PQC_SERIALIZATION_FAILED");
        expect(await codeOf(() => pqc.seal({ value: new Date() }))).toBe("PQC_SERIALIZATION_FAILED");
        expect(await codeOf(() => pqc.seal({ value: new Map() }))).toBe("PQC_SERIALIZATION_FAILED");
        const circular: any = {};
        circular.self = circular;
        expect(await codeOf(() => pqc.seal(circular))).toBe("PQC_SERIALIZATION_FAILED");
    });

    it("rejects malformed envelopes with stable codes", async () => {
        const { pqc } = await withHarness();
        expect(await codeOf(() => pqc.decrypt("not json"))).toBe("PQC_ENVELOPE_INVALID");
        expect(await codeOf(() => pqc.decrypt({ kind: "pqc-envelope", v: 99 }))).toBe(
            "PQC_ENVELOPE_VERSION_UNSUPPORTED",
        );
        expect(await codeOf(() => pqc.decrypt({ kind: "pqc-envelope", v: 1 }))).toBe("PQC_UNKNOWN_SCHEME");
        expect(
            await codeOf(() =>
                pqc.decrypt({
                    kind: "pqc-envelope",
                    v: 1,
                    scheme: "unknown",
                }),
            ),
        ).toBe("PQC_UNKNOWN_SCHEME");
    });

    it("inspects envelopes without decrypting", async () => {
        const { pqc, vault } = await withHarness();
        const envelope = await pqc.encrypt("inspect");
        expect(pqc.inspect(envelope)).toMatchObject({
            format: "pqc-envelope",
            version: 1,
            scheme: "hybrid-x25519-ml-kem-768",
            keyId: "test-pqc",
            keyVersion: 1,
        });
        const legacy = await vault.encrypt("legacy");
        expect(pqc.inspect(legacy).format).toBe("vault-aes-256-gcm");
        expect(pqc.inspect({ foo: "bar" }).format).toBe("unknown");
    });

    it("throws a typed error, not a partial plaintext, on bad authentication", async () => {
        const { pqc } = await withHarness();
        const envelope = await pqc.encrypt("complete secret");
        const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + "AAAA" };
        try {
            await pqc.decrypt(tampered);
            throw new Error("should have failed");
        } catch (error) {
            expect(error).toBeInstanceOf(PqcError);
            expect((error as PqcError).message).not.toContain("complete secret");
        }
    });

    it("honours an AbortSignal without returning key material", async () => {
        const { pqc } = await withHarness();
        const controller = new AbortController();
        controller.abort();
        expect(await codeOf(() => pqc.encrypt("aborted", { signal: controller.signal }))).toBe("PQC_ABORTED");
        const envelope = await pqc.encrypt("later");
        expect(await codeOf(() => pqc.decrypt(envelope, { signal: controller.signal }))).toBe("PQC_ABORTED");
    });
});
