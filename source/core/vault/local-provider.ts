import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
    randomUUID,
    scryptSync,
} from "node:crypto";
import type {
    VaultKeyMaterial,
    VaultKeyProvider,
    VaultKeyRecord,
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

/**
 * In-memory key provider for development and tests.
 *
 * Production modules implement {@link VaultKeyProvider} on top of AWS KMS,
 * GCP KMS, Azure Key Vault, HashiCorp Vault or an HSM. The framework owns the
 * lifecycle contract, not the key custody.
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

    async createKey(options: { id?: string; metadata?: Record<string, unknown> } = {}): Promise<VaultKeyRecord> {
        const id = options.id || `${this.keyPrefix}:${randomUUID()}`;
        const versions = this.keys.get(id) ?? new Map<number, StoredKey>();
        this.keys.set(id, versions);
        const version = versions.size + 1;
        const record: VaultKeyRecord = {
            id,
            version,
            algorithm: ALGORITHM,
            status: "active",
            createdAt: new Date().toISOString(),
            metadata: options.metadata,
        };
        versions.set(version, this.wrap(record, new Uint8Array(randomBytes(32))));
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
        return {
            record: stored.record,
            secret: this.unwrap(stored),
        };
    }

    async rotateKey(id: string): Promise<VaultKeyRecord> {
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
        const record: VaultKeyRecord = {
            id,
            version: nextVersion,
            algorithm: ALGORITHM,
            status: "active",
            createdAt: new Date().toISOString(),
            metadata: current.record.metadata,
        };
        versions.set(nextVersion, this.wrap(record, new Uint8Array(randomBytes(32))));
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
        // Crypto-shredding: the wrapped material is destroyed, so no future
        // decryption can succeed even if the metadata survives.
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
            throw new VaultError("VAULT_KEY_REVOKED", `Key "${stored.record.id}" version ${stored.record.version} has been shredded`);
        }
        const decipher = createDecipheriv(ALGORITHM, this.wrappingKey, stored.iv);
        decipher.setAuthTag(stored.tag);
        return new Uint8Array(Buffer.concat([
            decipher.update(stored.wrapped),
            decipher.final(),
        ]));
    }
}
