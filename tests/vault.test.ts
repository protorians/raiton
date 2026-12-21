import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { createVaultHarness } from "../source/framework/vault/testing.ts";
import { Encrypted, getEncryptedFields } from "../source/framework/vault/decorators.ts";
import { decryptEntity, encryptEntity, decryptFields, encryptFields } from "../source/framework/vault/fields.ts";
import { LocalKeyProvider } from "../source/core/vault/local-provider.ts";
import { Vault } from "../source/core/vault/vault.ts";
import { VaultError } from "../source/core/vault/errors.ts";

describe("vault", () => {
    it("encrypts and decrypts envelopes, including AAD", async () => {
        const { vault } = createVaultHarness();
        const envelope = await vault.encrypt("secret payload", { aad: "user:1" });
        expect(envelope.v).toBe(1);
        expect(envelope.ciphertext).not.toContain("secret");
        expect(await vault.decryptText(envelope, { aad: "user:1" })).toBe("secret payload");
        await expect(vault.decryptText(envelope, { aad: "user:2" })).rejects.toBeInstanceOf(VaultError);
    });

    it("signs and verifies values", async () => {
        const { vault } = createVaultHarness();
        const signature = await vault.sign("payload");
        expect(await vault.verify("payload", signature)).toBe(true);
        expect(await vault.verify("tampered", signature)).toBe(false);
    });

    it("rotates keys while old envelopes remain decryptable, then shreds", async () => {
        const { vault } = createVaultHarness();
        const first = await vault.encrypt("v1");
        const rotated = await vault.rotate(first.keyId);
        expect(rotated.version).toBe(first.keyVersion + 1);
        expect(await vault.decryptText(first)).toBe("v1");

        const second = await vault.encrypt("v2");
        expect(second.keyVersion).toBe(rotated.version);
        expect(await vault.decryptText(second)).toBe("v2");

        await vault.shred(first.keyId);
        await expect(vault.decryptText(second)).rejects.toBeInstanceOf(VaultError);
    });

    it("encrypts decorated fields and plain field lists", async () => {
        const { vault } = createVaultHarness();

        class Account {
            @Encrypted()
            secret = "top-secret";
            name = "Ada";
        }

        const account = new Account();
        expect(getEncryptedFields(account).map((field) => field.propertyKey)).toEqual(["secret"]);

        const encrypted = await encryptEntity(vault, account);
        expect(encrypted.secret).not.toBe("top-secret");
        const decrypted = await decryptEntity(vault, encrypted);
        expect(decrypted.secret).toBe("top-secret");
        expect(decrypted.name).toBe("Ada");

        const plain = await encryptFields(vault, { card: "4111", name: "Ada" }, ["card"]);
        expect(plain.card).not.toBe("4111");
        const restored = await decryptFields(vault, plain, ["card"]);
        expect(restored.card).toBe("4111");
    });

    it("creates an independent local provider", async () => {
        const vault = new Vault({
            provider: new LocalKeyProvider({ masterKey: "a".repeat(32), keyPrefix: "test" }),
        });
        const envelope = await vault.encrypt("hello");
        expect(await vault.decryptText(envelope)).toBe("hello");
        const keys = await vault.provider.listKeys();
        expect(keys.length).toBe(1);
        expect(keys[0].status).toBe("active");
    });
});
