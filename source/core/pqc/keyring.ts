import { randomUUID } from "node:crypto";
import type {
    PqcAlgorithm,
    PqcGenerateKeyOptions,
    PqcKeyPair,
    PqcKeyRecord,
    PqcKeyUsage,
    PqcSignatureAlgorithm,
    ResolvedPqcConfig,
} from "../../types/pqc.ts";
import type { VaultKeyMaterial, VaultKeyProvider, VaultKeyRecord } from "../../types/vault.ts";
import { VaultError } from "../vault/errors.ts";
import { PQC_ALGORITHM_META, isKemAlgorithm, isSignatureAlgorithm } from "./constants.ts";
import { PqcError, throwIfAborted } from "./errors.ts";
import type { PqcProvider } from "./provider.ts";
import type { PqcResolvedKey } from "./envelope.ts";
import { decodeBase64Url, encodeBase64Url, wipe } from "./bytes.ts";

function isPqcRecord(record: VaultKeyRecord): boolean {
    return record.algorithm !== "aes-256-gcm";
}

function mapStatus(record: VaultKeyRecord): PqcKeyRecord["status"] {
    return record.status;
}

function defaultUsage(record: VaultKeyRecord): PqcKeyUsage {
    if (record.usage) return record.usage;
    return isSignatureAlgorithm(record.algorithm) ? "signature" : "kem";
}

function mapRecord(record: VaultKeyRecord): PqcKeyRecord {
    return {
        id: record.id,
        version: record.version,
        usage: defaultUsage(record),
        algorithm: record.algorithm as PqcAlgorithm,
        status: mapStatus(record),
        ...(record.publicKey ? { publicKey: record.publicKey } : {}),
        createdAt: record.createdAt,
        ...(record.rotatedAt ? { rotatedAt: record.rotatedAt } : {}),
        ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
        ...(record.destroyedAt ? { destroyedAt: record.destroyedAt } : {}),
        ...(record.metadata ? { metadata: record.metadata } : {}),
    };
}

function mapVaultError(error: unknown, keyId: string, version?: number): never {
    if (error instanceof VaultError) {
        switch (error.code) {
            case "VAULT_KEY_REVOKED":
                throw new PqcError("PQC_KEY_REVOKED", `Key "${keyId}" version ${version ?? "active"} is revoked`, {
                    cause: error,
                    details: { keyId, version },
                });
            case "VAULT_KEY_DESTROYED":
                throw new PqcError(
                    "PQC_KEY_DESTROYED",
                    `Key "${keyId}" version ${version ?? "active"} has been destroyed`,
                    {
                        cause: error,
                        details: { keyId, version },
                    },
                );
            case "VAULT_KEY_NOT_FOUND":
                throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version ?? "active"} was not found`, {
                    cause: error,
                    details: { keyId, version },
                });
            default:
                throw new PqcError("PQC_OPERATION_FAILED", error.message, { cause: error });
        }
    }
    throw new PqcError("PQC_OPERATION_FAILED", error instanceof Error ? error.message : String(error), {
        cause: error,
    });
}

/**
 * PQC key lifecycle on top of the existing Vault provider.
 *
 * The Vault remains the authority for storage, versions, rotation, retirement,
 * revocation and crypto-shredding. The keyring adds algorithm/usage semantics
 * and lazily creates the default key.
 */
export class PqcKeyring {
    protected cached: PqcKeyRecord[] = [];

    constructor(
        protected readonly provider: VaultKeyProvider,
        protected readonly pqcProvider: PqcProvider,
        protected readonly config: ResolvedPqcConfig,
    ) {}

    async records(): Promise<PqcKeyRecord[]> {
        const records = (await this.provider.listKeys()).filter(isPqcRecord).map(mapRecord);
        this.cached = records;
        return records;
    }

    cachedRecords(): PqcKeyRecord[] {
        return this.cached;
    }

    async lazyDefaultId(): Promise<string> {
        return this.config.defaultKeyId || "default";
    }

    async resolveForEncrypt(
        usage: PqcKeyUsage,
        algorithm: PqcAlgorithm,
        keyId?: string,
        signal?: AbortSignal,
    ): Promise<PqcResolvedKey> {
        throwIfAborted(signal);
        const records = await this.records();
        const explicitId = keyId?.trim();

        if (explicitId) {
            const versions = records.filter((record) => record.id === explicitId);
            if (!versions.length) {
                if (this.config.defaultKeyId === explicitId || explicitId === "default") {
                    await this.generateKeyPair({ usage, algorithm, keyId: explicitId, signal });
                    return this.resolveForEncrypt(usage, algorithm, explicitId, signal);
                }
                throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${explicitId}" does not exist`, {
                    details: { keyId: explicitId },
                });
            }
            return this.resolveActiveFrom(versions, usage, algorithm, signal);
        }

        // Without an explicit key, reuse an active key for this exact usage and
        // algorithm. Otherwise choose a deterministic id: the configured
        // default for the first key, then `<default>:<algorithm>` so two
        // schemes never rotate each other on every operation.
        const candidates = records.filter(
            (record) => record.usage === usage && record.algorithm === algorithm && record.status === "active",
        );
        if (candidates.length) {
            const selected = candidates.sort((left, right) => right.version - left.version)[0];
            return this.material(selected.id, selected.version, usage, algorithm, signal);
        }

        const defaultId = this.config.defaultKeyId;
        let nextId: string;
        if (defaultId && !records.some((record) => record.id === defaultId)) {
            nextId = defaultId;
        } else if (defaultId) {
            nextId = `${defaultId}:${algorithm}`;
        } else {
            const base = usage === "signature" ? "default:signature" : "default";
            nextId = records.some((record) => record.id === base) ? `${base}:${algorithm}` : base;
        }
        await this.generateKeyPair({ usage, algorithm, keyId: nextId, signal });
        return this.resolveForEncrypt(usage, algorithm, nextId, signal);
    }

    protected async resolveActiveFrom(
        records: PqcKeyRecord[],
        usage: PqcKeyUsage,
        algorithm: PqcAlgorithm,
        signal?: AbortSignal,
    ): Promise<PqcResolvedKey> {
        const active = records
            .filter((record) => record.status === "active")
            .sort((left, right) => right.version - left.version);
        const matching = active.find((record) => record.usage === usage && record.algorithm === algorithm);
        if (matching) return this.material(matching.id, matching.version, usage, algorithm, signal);

        if (!active.length) {
            const destroyed = records.find((record) => record.status === "destroyed");
            if (destroyed) {
                throw new PqcError(
                    "PQC_KEY_DESTROYED",
                    `Key "${destroyed.id}" version ${destroyed.version} has been destroyed`,
                    {
                        details: { keyId: destroyed.id, version: destroyed.version },
                    },
                );
            }
            const revoked = records.find((record) => record.status === "revoked");
            if (revoked) {
                throw new PqcError("PQC_KEY_REVOKED", `Key "${revoked.id}" version ${revoked.version} is revoked`, {
                    details: { keyId: revoked.id, version: revoked.version },
                });
            }
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${records[0].id}" has no active version`, {
                details: { keyId: records[0].id },
            });
        }

        const sameUsage = records.find((record) => record.usage === usage);
        if (sameUsage && sameUsage.algorithm !== algorithm) {
            throw new PqcError(
                "PQC_KEY_ALGORITHM_MISMATCH",
                `Key "${sameUsage.id}" uses algorithm "${sameUsage.algorithm}", not "${algorithm}"`,
                { details: { keyId: sameUsage.id, algorithm: sameUsage.algorithm, expected: algorithm } },
            );
        }
        if (records.length) {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", `Key "${records[0].id}" is not usable for ${usage}`, {
                details: { keyId: records[0].id, usage: records[0].usage, expected: usage },
            });
        }
        throw new PqcError("PQC_KEY_NOT_FOUND", `No active key for usage "${usage}"`);
    }

    async material(
        keyId: string,
        version: number,
        usage: PqcKeyUsage,
        algorithm?: PqcAlgorithm,
        signal?: AbortSignal,
    ): Promise<PqcResolvedKey> {
        throwIfAborted(signal);
        let material: VaultKeyMaterial | undefined;
        try {
            material = await this.provider.getKey(keyId, version);
        } catch (error) {
            mapVaultError(error, keyId, version);
        }
        if (!material) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version} was not found`, {
                details: { keyId, version },
            });
        }
        const recordUsage = defaultUsage(material.record);
        if (recordUsage !== usage) {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", `Key "${keyId}" is a ${recordUsage} key, not ${usage}`, {
                details: { keyId, usage: recordUsage, expected: usage },
            });
        }
        if (algorithm && material.record.algorithm !== algorithm) {
            throw new PqcError(
                "PQC_KEY_ALGORITHM_MISMATCH",
                `Key "${keyId}" version ${version} uses "${material.record.algorithm}", not "${algorithm}"`,
                { details: { keyId, version, algorithm: material.record.algorithm, expected: algorithm } },
            );
        }
        const publicKey =
            material.publicKey ?? (material.record.publicKey ? decodeBase64Url(material.record.publicKey) : undefined);
        return {
            id: keyId,
            version,
            algorithm: material.record.algorithm as PqcAlgorithm,
            usage: recordUsage,
            secretKey: material.secret,
            ...(publicKey ? { publicKey } : {}),
        };
    }

    /** Public key lookup also supports destroyed signature keys (historical verification). */
    async publicKeyRecord(
        keyId: string,
        version: number,
        usage: PqcKeyUsage,
        algorithm?: PqcAlgorithm,
    ): Promise<{ record: VaultKeyRecord; publicKey: Uint8Array; usage: PqcKeyUsage }> {
        const records = await this.records();
        const record = records.find((item) => item.id === keyId && item.version === version);
        if (!record) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version} was not found`, {
                details: { keyId, version },
            });
        }
        if (record.status === "revoked") {
            throw new PqcError("PQC_KEY_REVOKED", `Key "${keyId}" version ${version} is revoked`, {
                details: { keyId, version },
            });
        }
        const recordUsage = record.usage;
        if (recordUsage !== usage) {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", `Key "${keyId}" is a ${recordUsage} key, not ${usage}`, {
                details: { keyId, usage: recordUsage, expected: usage },
            });
        }
        if (algorithm && record.algorithm !== algorithm) {
            throw new PqcError(
                "PQC_KEY_ALGORITHM_MISMATCH",
                `Key "${keyId}" uses "${record.algorithm}", not "${algorithm}"`,
                {
                    details: { keyId, algorithm: record.algorithm, expected: algorithm },
                },
            );
        }
        if (!record.publicKey) {
            throw new PqcError("PQC_KEY_PUBLIC_MISSING", `Key "${keyId}" version ${version} has no public key`);
        }
        const vaultRecord = (await this.provider.listKeys()).find(
            (item) => item.id === keyId && item.version === version,
        );
        if (!vaultRecord) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version} was not found`);
        }
        return { record: vaultRecord, publicKey: decodeBase64Url(record.publicKey), usage: recordUsage };
    }

    async generateKeyPair(options: PqcGenerateKeyOptions): Promise<PqcKeyPair> {
        throwIfAborted(options.signal);
        this.assertUsageAlgorithm(options.usage, options.algorithm);
        const keyId = options.keyId?.trim() || this.config.defaultKeyId || `pqc:${randomUUID()}`;

        const pair = await this.pqcProvider.generateKeyPair(options.algorithm, { signal: options.signal });
        try {
            const publicKey = this.pqcProvider.exportPublicKey(options.algorithm, pair.publicKey);
            const existing = (await this.provider.listKeys()).filter((record) => record.id === keyId);
            const record = existing.length
                ? await this.provider.rotateKey(keyId, {
                      algorithm: options.algorithm,
                      usage: options.usage,
                      secret: pair.secretKey,
                      publicKey: pair.publicKey,
                      ...(options.metadata ? { metadata: options.metadata } : {}),
                  })
                : await this.provider.createKey({
                      id: keyId,
                      algorithm: options.algorithm,
                      usage: options.usage,
                      secret: pair.secretKey,
                      publicKey: pair.publicKey,
                      ...(options.metadata ? { metadata: options.metadata } : {}),
                  });
            await this.records();
            return {
                ...mapRecord(record),
                publicKey,
            };
        } finally {
            wipe(pair.secretKey);
        }
    }

    protected assertUsageAlgorithm(usage: PqcKeyUsage, algorithm: PqcAlgorithm): void {
        const meta = PQC_ALGORITHM_META[algorithm];
        if (!meta) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unknown PQC algorithm "${String(algorithm)}"`);
        }
        if (usage === "signature" && !isSignatureAlgorithm(algorithm)) {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", `Algorithm "${algorithm}" cannot be used for signatures`, {
                details: { usage, algorithm },
            });
        }
        if (usage === "kem" && !isKemAlgorithm(algorithm)) {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", `Algorithm "${algorithm}" cannot be used for KEM operations`, {
                details: { usage, algorithm },
            });
        }
        if (usage === "encryption") {
            throw new PqcError("PQC_KEY_USAGE_MISMATCH", "PQC generateKeyPair supports kem and signature usages", {
                details: { usage },
            });
        }
    }

    async rotate(keyId: string, signal?: AbortSignal): Promise<PqcKeyRecord> {
        throwIfAborted(signal);
        const records = await this.records();
        const versions = records
            .filter((record) => record.id === keyId)
            .sort((left, right) => right.version - left.version);
        if (!versions.length) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" does not exist`, { details: { keyId } });
        }
        const current = versions[0];
        const pair = await this.pqcProvider.generateKeyPair(current.algorithm, { signal });
        try {
            const record = await this.provider.rotateKey(keyId, {
                algorithm: current.algorithm,
                usage: current.usage,
                secret: pair.secretKey,
                publicKey: pair.publicKey,
            });
            await this.records();
            return mapRecord(record);
        } finally {
            wipe(pair.secretKey);
        }
    }

    async revoke(keyId: string, version?: number): Promise<boolean> {
        const result = await this.provider.revokeKey(keyId, version);
        if (!result) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version ?? "latest"} was not found`);
        }
        await this.records();
        return result;
    }

    async shred(keyId: string, version?: number): Promise<boolean> {
        const result = this.provider.shredKey
            ? await this.provider.shredKey(keyId, version)
            : await this.provider.revokeKey(keyId, version);
        if (!result) {
            throw new PqcError("PQC_KEY_NOT_FOUND", `Key "${keyId}" version ${version ?? "latest"} was not found`);
        }
        await this.records();
        return result;
    }

    async exportPublicKey(
        keyId: string,
        version: number,
        usage: PqcKeyUsage = "kem",
        algorithm?: PqcAlgorithm,
    ): Promise<{ record: VaultKeyRecord; publicKey: string }> {
        const result = await this.publicKeyRecord(keyId, version, usage, algorithm);
        return {
            record: result.record,
            publicKey: encodeBase64Url(result.publicKey),
        };
    }
}
