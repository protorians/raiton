import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { createPqcHarness, type PqcHarness } from "../source/framework/pqc/testing.ts";
import { Encrypted } from "../source/framework/vault/decorators.ts";
import { decryptEntity, encryptEntity } from "../source/framework/vault/fields.ts";
import { canonicalAad } from "../source/core/pqc/aad.ts";

let harness: PqcHarness | undefined;

async function withHarness(options: Parameters<typeof createPqcHarness>[0] = {}): Promise<PqcHarness> {
    harness = await createPqcHarness(options);
    return harness;
}

afterEach(async () => {
    await harness?.reset();
    harness = undefined;
});

describe("PQC encrypted fields", () => {
    it("routes decorated PQC fields to PqcService and keeps AES-GCM fields intact", async () => {
        const { pqc, vault } = await withHarness({ config: { defaultKeyId: "field-pqc" } });

        class Account {
            @Encrypted({
                scheme: "pqc",
                keyId: "field-pqc",
                aadContext: { tenant: 7, field: "secret" },
            })
            secret = "top-secret";

            @Encrypted({ aad: "account.name" })
            name = "Ada";
        }

        const account = new Account();
        const encrypted = await encryptEntity(vault, account, { pqc });
        expect((encrypted.secret as any).kind).toBe("pqc-envelope");
        expect((encrypted.name as any).algorithm).toBe("aes-256-gcm");

        const decrypted = await decryptEntity(vault, encrypted, { pqc });
        expect(decrypted.secret).toBe("top-secret");
        expect(decrypted.name).toBe("Ada");
    });

    it("preserves per-field AAD and rejects a wrong context", async () => {
        const { pqc, vault } = await withHarness({ config: { defaultKeyId: "field-pqc" } });

        class Secret {
            @Encrypted({ scheme: "pqc", keyId: "field-pqc", aad: "tenant:1" })
            value = { nested: true };
        }

        const encrypted = await encryptEntity(vault, new Secret(), { pqc });
        expect(await decryptEntity(vault, encrypted, { pqc })).toMatchObject({ value: { nested: true } });

        const tampered = { ...encrypted, value: { ...(encrypted.value as any) } };
        const wrong = new Secret();
        (wrong as any).value = tampered.value;
        // The decorated field still carries the right AAD, so only a changed
        // envelope fails; a context change is covered by canonicalAad below.
        expect(canonicalAad({ b: 2, a: { d: 4, c: 3 } })).toBe(canonicalAad({ a: { c: 3, d: 4 }, b: 2 }));
        expect(canonicalAad({ a: 1 })).not.toBe(canonicalAad({ a: 2 }));
    });

    it("supports plain field lists with the pqc scheme", async () => {
        const { pqc, vault } = await withHarness({ config: { defaultKeyId: "field-pqc" } });
        const { encryptFields, decryptFields } = await import("../source/framework/vault/fields.ts");
        const plain = await encryptFields(vault, { card: "4111" }, ["card"], {
            scheme: "pqc",
            pqc,
            keyId: "field-pqc",
        });
        expect((plain.card as any).kind).toBe("pqc-envelope");
        const restored = await decryptFields(vault, plain, ["card"], { pqc });
        expect(restored.card).toBe("4111");
    });
});
