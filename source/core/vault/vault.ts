import {
    createCipheriv,
    createDecipheriv,
    createHmac,
    randomBytes,
    timingSafeEqual,
} from "node:crypto";
import type {
    VaultConfig,
    VaultEncryptOptions,
    VaultEnvelope,
    VaultHealth,
    VaultKeyProvider,
    VaultService,
    VaultSignOptions,
} from "../../types/vault.ts";
import {VaultError} from "./errors.ts";
import {LocalKeyProvider} from "./local-provider.ts";

export interface VaultOptions {
    provider: VaultKeyProvider;
    defaultKeyId?: string;
}

function toBase64(value: Uint8Array): string {
    return Buffer.from(value).toString("base64");
}

function fromBase64(value: string): Uint8Array {
    return new Uint8Array(Buffer.from(value, "base64"));
}

function asBytes(value: string | Uint8Array): Uint8Array {
    return typeof value === "string" ? new TextEncoder().encode(value) : value;
}

/** The cryptographic vault used by modules and application code. */
export class Vault implements VaultService {
    public readonly provider: VaultKeyProvider;
    protected readonly defaultKeyId?: string;

    constructor(options: VaultOptions) {
        this.provider = options.provider;
        this.defaultKeyId = options.defaultKeyId;
    }

    public async encrypt(plaintext: string | Uint8Array, options: VaultEncryptOptions = {}): Promise<VaultEnvelope> {
        const material = await this.resolveKey(options.keyId);
        const iv = new Uint8Array(randomBytes(12));
        const cipher = createCipheriv("aes-256-gcm", material.secret, iv);
        if (options.aad) cipher.setAAD(new TextEncoder().encode(options.aad));
        const ciphertext = new Uint8Array(Buffer.concat([
            cipher.update(asBytes(plaintext)),
            cipher.final(),
        ]));
        return {
            v: 1,
            keyId: material.record.id,
            keyVersion: material.record.version,
            algorithm: "aes-256-gcm",
            iv: toBase64(iv),
            tag: toBase64(new Uint8Array(cipher.getAuthTag())),
            ciphertext: toBase64(ciphertext),
            ...(options.aad ? {aad: options.aad} : {}),
            createdAt: new Date().toISOString(),
        };
    }

    public async decrypt(envelope: VaultEnvelope, options: {aad?: string} = {}): Promise<Uint8Array> {
        if (!envelope || envelope.v !== 1 || envelope.algorithm !== "aes-256-gcm") {
            throw new VaultError("VAULT_INVALID_ENVELOPE", "Unsupported vault envelope");
        }
        const material = await this.provider.getKey(envelope.keyId, envelope.keyVersion);
        if (!material) {
            throw new VaultError("VAULT_KEY_NOT_FOUND", `Key "${envelope.keyId}" version ${envelope.keyVersion} was not found`);
        }
        if (material.record.algorithm !== "aes-256-gcm") {
            throw new VaultError("VAULT_KEY_USAGE_MISMATCH", `Key "${envelope.keyId}" is not an AES-GCM key`);
        }
        try {
            const decipher = createDecipheriv("aes-256-gcm", material.secret, fromBase64(envelope.iv));
            decipher.setAuthTag(fromBase64(envelope.tag));
            const aad = options.aad ?? envelope.aad;
            if (aad) decipher.setAAD(new TextEncoder().encode(aad));
            return new Uint8Array(Buffer.concat([
                decipher.update(fromBase64(envelope.ciphertext)),
                decipher.final(),
            ]));
        } catch (error: any) {
            throw new VaultError("VAULT_DECRYPT_FAILED", "Unable to decrypt the envelope", {
                cause: error?.message ?? String(error),
            });
        }
    }

    public async decryptText(envelope: VaultEnvelope, options: {aad?: string} = {}): Promise<string> {
        return new TextDecoder().decode(await this.decrypt(envelope, options));
    }

    public async sign(value: string | Uint8Array, options: VaultSignOptions = {}): Promise<string> {
        const material = await this.resolveKey(options.keyId);
        return createHmac("sha256", material.secret)
            .update(asBytes(value))
            .digest("base64url");
    }

    public async verify(value: string | Uint8Array, signature: string, options: VaultSignOptions = {}): Promise<boolean> {
        const expected = await this.sign(value, options);
        const left = Buffer.from(expected);
        const right = Buffer.from(signature);
        return left.length === right.length && timingSafeEqual(left, right);
    }

    public rotate(keyId: string) {
        return this.provider.rotateKey(keyId);
    }

    public async shred(keyId: string): Promise<boolean> {
        const versions = (await this.provider.listKeys()).filter(key => key.id === keyId);
        if (!versions.length) return false;
        let shredded = false;
        for (const key of versions) {
            // `shredKey` destroys the secret material while `revokeKey` only
            // refuses future use. Providers without `shredKey` keep the
            // historical revocation behavior.
            shredded = this.provider.shredKey
                ? (await this.provider.shredKey(keyId, key.version)) || shredded
                : (await this.provider.revokeKey(keyId, key.version)) || shredded;
        }
        return shredded;
    }

    public async health(): Promise<VaultHealth> {
        try {
            const keys = await this.provider.listKeys();
            return {
                status: keys.some(key => key.status === "active") ? "ok" : "degraded",
                provider: this.provider.name,
                keys: keys.length,
                ...(keys.length ? {} : {message: "No key has been created yet"}),
            };
        } catch (error: any) {
            return {
                status: "down",
                provider: this.provider.name,
                keys: 0,
                message: error?.message ?? String(error),
            };
        }
    }

    protected async resolveKey(keyId?: string) {
        const id = keyId ?? this.defaultKeyId;
        if (id) {
            const material = await this.provider.getKey(id);
            if (material) {
                if (material.record.algorithm !== "aes-256-gcm") {
                    throw new VaultError("VAULT_KEY_USAGE_MISMATCH", `Key "${id}" is not an AES-GCM key`);
                }
                return material;
            }
            throw new VaultError("VAULT_KEY_NOT_FOUND", `Key "${id}" does not exist`);
        }
        // The Vault keeps owning classic AES-GCM envelopes: PQC keys share the
        // same provider but are never selected for `vault.encrypt()`.
        const keys = (await this.provider.listKeys())
            .filter(key => key.algorithm === "aes-256-gcm");
        const active = keys.find(key => key.status === "active");
        if (active) {
            const material = await this.provider.getKey(active.id, active.version);
            if (material) return material;
        }
        // First use creates the default key lazily.
        const created = await this.provider.createKey({id: "default"});
        const material = await this.provider.getKey(created.id, created.version);
        if (!material) {
            throw new VaultError("VAULT_KEY_NOT_FOUND", 'Unable to create the default vault key');
        }
        return material;
    }
}

export function createLocalVault(config: VaultConfig = {}): Vault {
    const envName = config.masterKeyEnv || "RAITON_VAULT_MASTER_KEY";
    return new Vault({
        provider: new LocalKeyProvider({
            masterKey: process.env[envName],
            keyPrefix: config.keyPrefix,
        }),
        defaultKeyId: config.defaultKeyId,
    });
}
