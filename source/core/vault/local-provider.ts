import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
    randomUUID,
} from "node:crypto";
import type {
    VaultCreateKeyOptions,
    VaultKeyMaterial,
    VaultKeyProvider,
    VaultKeyRecord,
    VaultRotateKeyOptions,
} from "../../types/vault.ts";
import {VaultError} from "./errors.ts";

export interface LocalKeyProviderOptions {
    /** Master secret used to wrap key material at rest, in memory. */
    masterKey?: string | Uint8Array;
    /** Prefix applied to generated key identifiers. */
    keyPrefix?: string;
}

interface StoredKey {
    record: VaultKeyRecord;
    wrapped: Uint8Array;
    iv: Uint8Array;
    tag: Uint8Array;
}

const ALGORITHM = "aes-256-gcm";

function deriveMasterKey(masterKey?: string | Uint8Array): Uint8Array {
    if (masterKey instanceof Uint8Array && masterKey.length >= 32) return masterKey.slice(0, 32);
    if (typeof masterKey === "string" && masterKey.length >= 32) {
        return new Uint8Array(createHash("sha256").update(masterKey).digest());
    }
    // Explicitly development-only: a process-local master key. Keys are lost on
    // restart, which is safer than silently using a hard-coded secret.
    return new Uint8Array(randomBytes(32));
}

function toBase64Url(value: Uint8Array): string {
    return Buffer.from(value).toString("base64url");
}

function fromBase64Url(value: string): Uint8Array {
    return new Uint8Array(Buffer.from(value, "base64url"));
}

function isAes(algorithm: string): boolean {
    return algorithm === ALGORITHM;
}

/**
 * In-memory key provider for development and tests.
 *
 * Production modules implement {@link VaultKeyProvider} on top of AWS KMS,
 * GCP KMS, Azure Key Vault, HashiCorp Vault or an HSM. The framework owns the
 * lifecycle contract, not the key custody.
 *
 * Spec 011 extends storage with algorithm, usage and public key while keeping
 * the default AES-GCM path byte-for-byte compatible.
 */
export class LocalKeyProvider implements VaultKeyProvider {
    public readonly name = "local";

    protected readonly keys = new Map<string, Map<number, StoredKey>>();
    protected readonly wrappingKey: Uint8Array;
    protected readonly keyPrefix: string;

    constructor(options: LocalKeyProviderOptions = {}) {
        this.wrappingKey = deriveMasterKey(options.masterKey);
        this.keyPrefix = options.keyPrefix || "vault";
    }

    async createKey(options: VaultCreateKeyOptions = {}): Promise<VaultKeyRecord> {
        const id = options.id || `${this.keyPrefix}:${randomUUID()}`;
        const versions = this.keys.get(id) ?? new Map<number, StoredKey>();
        this.keys.set(id, versions);
        const version = versions.size + 1;
        const algorithm = options.algorithm ?? ALGORITHM;
        const usage = options.usage ?? (isAes(algorithm) ? "encryption" : undefined);
        const secret = options.secret
            ? new Uint8Array(options.secret)
            : this.generateSecret(algorithm);
        const record: VaultKeyRecord = {
            id,
            version,
            algorithm,
            status: "active",
            ...(usage ? {usage} : {}),
            ...(options.publicKey ? {publicKey: toBase64Url(options.publicKey)} : {}),
            createdAt: new Date().toISOString(),
            metadata: options.metadata,
        };
        versions.set(version, this.wrap(record, secret));
        return record;
    }

    async getKey(id: string, version?: number): Promise<VaultKeyMaterial | undefined> {
        const versions = this.keys.get(id);
        if (!versions?.size) return undefined;
        const selectedVersion = version ?? Math.max(...versions.keys());
        const stored = versions.get(selectedVersion);
        if (!stored) return undefined;
        if (stored.record.status === "revoked") {
            throw new VaultError("VAULT_KEY_REVOKED", `Key "${id}" version ${selectedVersion} is revoked`);
        }
        if (stored.record.status === "destroyed" || !stored.wrapped.length) {
            throw new VaultError("VAULT_KEY_DESTROYED", `Key "${id}" version ${selectedVersion} has been destroyed`);
        }
        return {
            record: stored.record,
            secret: this.unwrap(stored),
            ...(stored.record.publicKey ? {publicKey: fromBase64Url(stored.record.publicKey)} : {}),
        };
    }

    async rotateKey(id: string, options: VaultRotateKeyOptions = {}): Promise<VaultKeyRecord> {
        const versions = this.keys.get(id);
        if (!versions?.size) {
            throw new VaultError("VAULT_KEY_NOT_FOUND", `Key "${id}" does not exist`);
        }
        const currentVersion = Math.max(...versions.keys());
        const current = versions.get(currentVersion)!;
        current.record = {
            ...current.record,
            status: "retired",
            rotatedAt: new Date().toISOString(),
        };
        const nextVersion = currentVersion + 1;
        const algorithm = options.algorithm ?? current.record.algorithm;
        const usage = options.usage ?? current.record.usage;
        const secret = options.secret
            ? new Uint8Array(options.secret)
            : this.generateSecret(algorithm);
        const publicKey = options.publicKey
            ? new Uint8Array(options.publicKey)
            : current.record.publicKey
                ? fromBase64Url(current.record.publicKey)
                : undefined;
        if (!isAes(algorithm) && !publicKey?.length) {
            throw new VaultError("VAULT_INVALID_KEY_MATERIAL", `Key "${id}" requires a public key to rotate`);
        }
        const record: VaultKeyRecord = {
            id,
            version: nextVersion,
            algorithm,
            status: "active",
            ...(usage ? {usage} : {}),
            ...(publicKey?.length ? {publicKey: toBase64Url(publicKey)} : {}),
            createdAt: new Date().toISOString(),
            metadata: options.metadata ?? current.record.metadata,
        };
        versions.set(nextVersion, this.wrap(record, secret));
        return record;
    }

    async revokeKey(id: string, version?: number): Promise<boolean> {
        const versions = this.keys.get(id);
        if (!versions?.size) return false;
        const selected = version ?? Math.max(...versions.keys());
        const stored = versions.get(selected);
        if (!stored) return false;
        stored.record = {
            ...stored.record,
            status: "revoked",
            revokedAt: new Date().toISOString(),
        };
        return true;
    }

    async shredKey(id: string, version?: number): Promise<boolean> {
        const versions = this.keys.get(id);
        if (!versions?.size) return false;
        const selected = version ?? Math.max(...versions.keys());
        const stored = versions.get(selected);
        if (!stored) return false;
        stored.record = {
            ...stored.record,
            status: "destroyed",
            destroyedAt: new Date().toISOString(),
        };
        // Crypto-shredding: destroy the wrapped material. A public verification
        // key may remain available for historical signatures.
        stored.wrapped.fill(0);
        stored.iv.fill(0);
        stored.tag.fill(0);
        stored.wrapped = new Uint8Array();
        stored.iv = new Uint8Array();
        stored.tag = new Uint8Array();
        return true;
    }

    async listKeys(): Promise<VaultKeyRecord[]> {
        return [...this.keys.values()]
            .flatMap(versions => [...versions.values()].map(stored => stored.record))
            .sort((left, right) => left.id.localeCompare(right.id) || left.version - right.version);
    }

    async close(): Promise<void> {
        for (const versions of this.keys.values()) {
            for (const stored of versions.values()) {
                stored.wrapped.fill(0);
                stored.iv.fill(0);
                stored.tag.fill(0);
            }
        }
        this.keys.clear();
        this.wrappingKey.fill(0);
    }

    protected generateSecret(algorithm: string): Uint8Array {
        if (isAes(algorithm)) return new Uint8Array(randomBytes(32));
        throw new VaultError(
            "VAULT_INVALID_KEY_MATERIAL",
            `Algorithm "${algorithm}" requires explicitly generated secret material`,
        );
    }

    protected wrap(record: VaultKeyRecord, secret: Uint8Array): StoredKey {
        const iv = new Uint8Array(randomBytes(12));
        const cipher = createCipheriv(ALGORITHM, this.wrappingKey, iv);
        const wrapped = new Uint8Array(Buffer.concat([
            cipher.update(secret),
            cipher.final(),
        ]));
        return {
            record,
            wrapped,
            iv,
            tag: new Uint8Array(cipher.getAuthTag()),
        };
    }

    protected unwrap(stored: StoredKey): Uint8Array {
        if (!stored.wrapped.length) {
            throw new VaultError(
                "VAULT_KEY_DESTROYED",
                `Key "${stored.record.id}" version ${stored.record.version} has been shredded`,
            );
        }
        const decipher = createDecipheriv(ALGORITHM, this.wrappingKey, stored.iv);
        decipher.setAuthTag(stored.tag);
        return new Uint8Array(Buffer.concat([
            decipher.update(stored.wrapped),
            decipher.final(),
        ]));
    }
}
