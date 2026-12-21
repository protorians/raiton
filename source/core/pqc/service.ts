import { Value } from "@sinclair/typebox/value";
import type { TSchema } from "@sinclair/typebox";
import type {
    PqcDecryptOptions,
    PqcDiagnostic,
    PqcEncryptOptions,
    PqcEnvelope,
    PqcExportedPublicKey,
    PqcExportPublicKeyOptions,
    PqcGenerateKeyOptions,
    PqcHealth,
    PqcInspection,
    PqcKeyPair,
    PqcKeyRecord,
    PqcMetricsSnapshot,
    PqcMigrationOptions,
    PqcMigrationReport,
    PqcMigrationResult,
    PqcOpenOptions,
    PqcProviderCapabilities,
    PqcScheme,
    PqcSealOptions,
    PqcServiceInterface,
    PqcSignature,
    PqcSignatureAlgorithm,
    PqcSignOptions,
    PqcVerifyOptions,
    ResolvedPqcConfig,
} from "../../types/pqc.ts";
import type { VaultEnvelope, VaultService } from "../../types/vault.ts";
import { PQC_AAD_CHECK_BYTES, PQC_SCHEME_IDS, isPqcScheme, isSignatureAlgorithm, schemeInfo } from "./constants.ts";
import { PqcError, asPqcError, throwIfAborted } from "./errors.ts";
import { asBytes, decodeBase64Url, wipe } from "./bytes.ts";
import { buildEnvelope, openEnvelope, parsePqcEnvelope } from "./envelope.ts";
import { buildSignature, parsePqcSignature, signatureMessage } from "./signature.ts";
import { PqcKeyring } from "./keyring.ts";
import { PqcMetrics } from "./metrics.ts";
import { inspectPqcValue } from "./migration.ts";
import { buildPqcDiagnostics } from "./diagnostics.ts";
import type { PqcProvider } from "./provider.ts";

export interface PqcServiceOptions {
    provider: PqcProvider;
    vault: VaultService;
    config: ResolvedPqcConfig;
    keyring?: PqcKeyring;
    metrics?: PqcMetrics;
}

interface PqcManifestSection {
    enabled: boolean;
    provider: string;
    providerVersion?: string;
    schemes: PqcScheme[];
    signatures: PqcSignatureAlgorithm[];
    enforceHybrid: boolean;
    allowLegacyDecrypt: boolean;
    defaultScheme: PqcScheme;
    defaultSignature: PqcSignatureAlgorithm;
    keys: Array<{
        id: string;
        version: number;
        usage: string;
        algorithm: string;
        status: string;
        createdAt: string;
        hasPublicKey: boolean;
    }>;
}

function assertJsonValue(value: unknown, ancestors: Set<object>): void {
    if (value === null || typeof value === "string" || typeof value === "boolean") return;
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new PqcError("PQC_SERIALIZATION_FAILED", "Cannot seal NaN or Infinity");
        }
        return;
    }
    if (value === undefined || typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "Cannot seal a non-JSON value");
    }
    if (
        value instanceof Date ||
        value instanceof Map ||
        value instanceof Set ||
        value instanceof RegExp ||
        value instanceof WeakMap ||
        value instanceof WeakSet
    ) {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "Cannot seal Date, Map, Set or RegExp values");
    }
    if (ancestors.has(value)) {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "Cannot seal a circular value");
    }
    ancestors.add(value);
    if (Array.isArray(value)) {
        for (const item of value) assertJsonValue(item, ancestors);
    } else {
        for (const item of Object.values(value as Record<string, unknown>)) {
            if (item === undefined) continue;
            assertJsonValue(item, ancestors);
        }
    }
    ancestors.delete(value);
}

function serializeJson(value: unknown): string {
    if (value === undefined) {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "Cannot seal an undefined value");
    }
    assertJsonValue(value, new Set());
    let text: string | undefined;
    try {
        text = JSON.stringify(value);
    } catch (error) {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "The value is not JSON-serializable", { cause: error });
    }
    if (text === undefined) {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "The value is not JSON-serializable");
    }
    return text;
}

/**
 * Reusable PQC service.
 *
 * It has no HTTP dependency: controllers, services, queue processors, event
 * subscribers and tests use the same instance and the same envelope format.
 */
export class PqcService implements PqcServiceInterface {
    public readonly provider: PqcProvider;
    public readonly vault: VaultService;
    public readonly config: ResolvedPqcConfig;
    public readonly keyring: PqcKeyring;
    public readonly metrics: PqcMetrics;

    constructor(options: PqcServiceOptions) {
        this.provider = options.provider;
        this.vault = options.vault;
        this.config = options.config;
        this.metrics = options.metrics ?? new PqcMetrics();
        this.keyring = options.keyring ?? new PqcKeyring(options.vault.provider, options.provider, options.config);
    }

    public get enabled(): boolean {
        return this.config.enabled;
    }

    async ready(): Promise<void> {
        await this.provider.ready?.();
        // Populate the non-sensitive inventory cache used by the manifest.
        // A provider that cannot list keys still starts; health reports it.
        await this.keyring.records().catch(() => undefined);
    }

    capabilities(): PqcProviderCapabilities {
        return this.provider.capabilities();
    }

    schemes(): PqcScheme[] {
        return [...PQC_SCHEME_IDS];
    }

    protected assertEnabled(): void {
        if (!this.config.enabled) {
            throw new PqcError("PQC_DISABLED", "PQC is disabled in the project configuration");
        }
    }

    protected async measure<T>(
        operation: string,
        labels: { scheme?: string; algorithm?: string },
        action: () => Promise<T>,
    ): Promise<T> {
        const started = Date.now();
        try {
            const output = await action();
            this.metrics.record(operation, "ok", Date.now() - started, labels);
            return output;
        } catch (error) {
            this.metrics.record(operation, "error", Date.now() - started, labels);
            throw error;
        }
    }

    async encrypt(plaintext: string | Uint8Array, options: PqcEncryptOptions = {}): Promise<PqcEnvelope> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        // Reject obviously oversized strings before allocating their UTF-8
        // representation. Multi-byte characters are checked again below.
        if (typeof plaintext === "string" && plaintext.length > this.config.maxPayloadBytes) {
            throw new PqcError("PQC_PAYLOAD_TOO_LARGE", "The plaintext exceeds pqc.maxPayloadBytes", {
                details: { length: plaintext.length, maxPayloadBytes: this.config.maxPayloadBytes },
            });
        }
        const bytes = asBytes(plaintext);
        if (bytes.length > this.config.maxPayloadBytes) {
            throw new PqcError("PQC_PAYLOAD_TOO_LARGE", "The plaintext exceeds pqc.maxPayloadBytes", {
                details: { length: bytes.length, maxPayloadBytes: this.config.maxPayloadBytes },
            });
        }
        const scheme = options.scheme ?? this.config.defaultScheme;
        if (!isPqcScheme(scheme)) {
            throw new PqcError("PQC_UNKNOWN_SCHEME", `Unknown PQC scheme "${String(scheme)}"`, {
                details: { supported: PQC_SCHEME_IDS },
            });
        }
        const info = schemeInfo(scheme);
        if (this.config.enforceHybrid && !info.hybrid) {
            throw new PqcError("PQC_HYBRID_ENFORCED", `Scheme "${scheme}" is not hybrid and enforceHybrid is enabled`);
        }
        return this.measure("encrypt", { scheme, algorithm: info.kem }, async () => {
            const key = await this.keyring.resolveForEncrypt("kem", info.kem, options.keyId, options.signal);
            return buildEnvelope({
                provider: this.provider,
                scheme,
                key,
                plaintext: bytes,
                aad: options.aad,
                signal: options.signal,
            });
        });
    }

    async decrypt(envelope: PqcEnvelope | unknown, options: PqcDecryptOptions = {}): Promise<Uint8Array> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        const inspection = inspectPqcValue(envelope);
        if (inspection.format === "vault-aes-256-gcm") {
            return this.measure("decrypt", { scheme: "vault-aes-256-gcm", algorithm: "aes-256-gcm" }, () =>
                this.legacyDecrypt(envelope, options.aad ?? undefined, options.signal),
            );
        }
        if (inspection.format !== "pqc-envelope") {
            throw new PqcError("PQC_ENVELOPE_INVALID", "The value is not a supported PQC envelope", {
                details: { format: inspection.format, reason: inspection.reason },
            });
        }
        const parsed = parsePqcEnvelope(envelope, { maxBytes: this.config.maxPayloadBytes });
        const info = schemeInfo(parsed.scheme);
        if (this.config.enforceHybrid && !info.hybrid) {
            throw new PqcError("PQC_HYBRID_ENFORCED", `Envelope scheme "${parsed.scheme}" is not hybrid`);
        }
        let ciphertextBytes: number;
        try {
            ciphertextBytes = decodeBase64Url(parsed.ciphertext).length;
        } catch (error) {
            throw new PqcError("PQC_ENVELOPE_INVALID", "The envelope ciphertext is not valid base64url", {
                cause: error,
            });
        }
        if (ciphertextBytes > this.config.maxPayloadBytes + PQC_AAD_CHECK_BYTES) {
            throw new PqcError("PQC_PAYLOAD_TOO_LARGE", "The envelope exceeds pqc.maxPayloadBytes", {
                details: { length: ciphertextBytes, maxPayloadBytes: this.config.maxPayloadBytes },
            });
        }
        return this.measure("decrypt", { scheme: parsed.scheme, algorithm: parsed.kem }, async () => {
            const key = await this.keyring.material(parsed.keyId, parsed.keyVersion, "kem", parsed.kem, options.signal);
            return openEnvelope({
                provider: this.provider,
                envelope: parsed,
                key,
                aad: options.aad,
                signal: options.signal,
            });
        });
    }

    async decryptText(envelope: PqcEnvelope | unknown, options: PqcDecryptOptions = {}): Promise<string> {
        return new TextDecoder().decode(await this.decrypt(envelope, options));
    }

    async seal(value: unknown, options: PqcSealOptions = {}): Promise<PqcEnvelope> {
        const text = serializeJson(value);
        const { contract: _contract, ...encryptOptions } = options;
        return this.encrypt(text, encryptOptions);
    }

    async open<T = unknown>(envelope: PqcEnvelope | unknown, options: PqcOpenOptions = {}): Promise<T> {
        const text = await this.decryptText(envelope, {
            aad: options.aad,
            signal: options.signal,
        });
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch (error) {
            throw new PqcError("PQC_SERIALIZATION_FAILED", "The decrypted value is not valid JSON", { cause: error });
        }
        if (!options.contract) return value as T;

        let valid = false;
        try {
            valid = Value.Check(options.contract as TSchema, value);
        } catch (error) {
            throw new PqcError(
                "PQC_CONTRACT_VALIDATION_FAILED",
                "The provided contract is not a valid TypeBox schema",
                {
                    cause: error,
                },
            );
        }
        if (!valid) {
            let paths: string[] = [];
            try {
                paths = [...Value.Errors(options.contract as TSchema, value)]
                    .slice(0, 8)
                    .map((error) => error.path || "/");
            } catch {
                // Keep the stable failure code even if error reporting fails.
            }
            throw new PqcError("PQC_CONTRACT_VALIDATION_FAILED", "The decrypted value does not match the contract", {
                details: { paths },
            });
        }
        try {
            return Value.Decode(options.contract as TSchema, value) as T;
        } catch (error) {
            throw new PqcError(
                "PQC_CONTRACT_VALIDATION_FAILED",
                "The decrypted value cannot be decoded by the contract",
                {
                    cause: error,
                },
            );
        }
    }

    async sign(value: string | Uint8Array, options: PqcSignOptions = {}): Promise<PqcSignature> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        const algorithm = options.algorithm ?? this.config.defaultSignature;
        if (!isSignatureAlgorithm(algorithm)) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unknown signature algorithm "${String(algorithm)}"`);
        }
        return this.measure("sign", { algorithm }, async () => {
            const records = await this.keyring.records();
            let keyId = options.keyId;
            if (!keyId) {
                const active = records
                    .filter(
                        (record) =>
                            record.usage === "signature" &&
                            record.algorithm === algorithm &&
                            record.status === "active",
                    )
                    .sort((left, right) => right.version - left.version)[0];
                keyId = active?.id ?? `${this.config.defaultKeyId || "default"}:signature`;
                if (!active && !records.some((record) => record.id === keyId)) {
                    await this.keyring.generateKeyPair({
                        usage: "signature",
                        algorithm,
                        keyId,
                        signal: options.signal,
                    });
                }
            }
            const key = await this.keyring.resolveForEncrypt("signature", algorithm, keyId, options.signal);
            try {
                const message = signatureMessage(algorithm, key.id, key.version, value);
                const signature = await this.provider.sign(algorithm, key.secretKey!, message, {
                    signal: options.signal,
                });
                return buildSignature({
                    algorithm,
                    keyId: key.id,
                    keyVersion: key.version,
                    signature,
                });
            } finally {
                wipe(key.secretKey);
            }
        });
    }

    async verify(
        value: string | Uint8Array,
        signature: PqcSignature | unknown,
        options: PqcVerifyOptions = {},
    ): Promise<boolean> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        const parsed = parsePqcSignature(signature);
        const algorithm = parsed.algorithm;
        return this.measure("verify", { algorithm }, async () => {
            let publicKey: Uint8Array;
            if (options.publicKey) {
                publicKey = this.provider.importPublicKey(algorithm, options.publicKey);
            } else {
                const keyId = options.keyId ?? parsed.keyId;
                const keyVersion = options.keyVersion ?? parsed.keyVersion;
                const record = await this.keyring.publicKeyRecord(keyId, keyVersion, "signature", algorithm);
                publicKey = record.publicKey;
            }
            const message = signatureMessage(
                algorithm,
                options.keyId ?? parsed.keyId,
                options.keyVersion ?? parsed.keyVersion,
                value,
            );
            const bytes = decodeBase64Url(parsed.signature);
            return this.provider.verify(algorithm, publicKey, message, bytes, { signal: options.signal });
        });
    }

    async generateKeyPair(options: PqcGenerateKeyOptions): Promise<PqcKeyPair> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        return this.measure("generateKeyPair", { algorithm: options.algorithm }, () =>
            this.keyring.generateKeyPair(options),
        );
    }

    async rotate(keyId: string, signal?: AbortSignal): Promise<PqcKeyRecord> {
        this.assertEnabled();
        return this.measure("rotate", {}, () => this.keyring.rotate(keyId, signal));
    }

    async revoke(keyId: string, version?: number): Promise<boolean> {
        this.assertEnabled();
        return this.measure("revoke", {}, () => this.keyring.revoke(keyId, version));
    }

    async shred(keyId: string, version?: number): Promise<boolean> {
        this.assertEnabled();
        return this.measure("shred", {}, () => this.keyring.shred(keyId, version));
    }

    async exportPublicKey(options: PqcExportPublicKeyOptions = {}): Promise<PqcExportedPublicKey> {
        this.assertEnabled();
        throwIfAborted(options.signal);
        const records = await this.keyring.records();
        let record: PqcKeyRecord | undefined;
        if (options.keyId) {
            const versions = records
                .filter((item) => item.id === options.keyId)
                .sort((left, right) => right.version - left.version);
            record = options.version
                ? versions.find((item) => item.version === options.version)
                : (versions.find((item) => item.status === "active") ?? versions[0]);
        } else {
            record = records
                .filter(
                    (item) => item.status === "active" && (!options.algorithm || item.algorithm === options.algorithm),
                )
                .sort((left, right) => right.version - left.version)[0];
        }
        if (!record) {
            throw new PqcError("PQC_KEY_NOT_FOUND", "No matching key is available for public key export");
        }
        const usage = record.usage;
        const exported = await this.keyring.exportPublicKey(
            record.id,
            record.version,
            usage,
            options.algorithm ?? record.algorithm,
        );
        return {
            algorithm: record.algorithm,
            keyId: record.id,
            keyVersion: record.version,
            publicKey: exported.publicKey,
        };
    }

    async records(): Promise<PqcKeyRecord[]> {
        return this.keyring.records();
    }

    cachedRecords(): PqcKeyRecord[] {
        return this.keyring.cachedRecords();
    }

    inspect(envelope: unknown): PqcInspection {
        return inspectPqcValue(envelope);
    }

    async migrate(envelope: unknown, options: PqcMigrationOptions = {}): Promise<PqcMigrationResult> {
        this.assertEnabled();
        const inspection = inspectPqcValue(envelope);
        if (inspection.format === "pqc-envelope") {
            try {
                const parsed = parsePqcEnvelope(envelope, { maxBytes: this.config.maxPayloadBytes });
                return {
                    status: "unchanged",
                    from: "pqc-envelope",
                    to: "pqc-envelope",
                    envelope: parsed,
                };
            } catch (error) {
                return this.failedMigration("pqc-envelope", error);
            }
        }
        if (inspection.format !== "vault-aes-256-gcm") {
            return {
                status: "failed",
                from: inspection.format,
                to: "pqc-envelope",
                code: "PQC_MIGRATION_FAILED",
                message: "The value is not a migratable envelope",
            };
        }
        try {
            const legacy = this.parseLegacyEnvelope(envelope);
            const plaintext = await this.legacyDecryptValue(legacy, options.aad ?? legacy.aad, options.signal);
            const migrated = await this.encrypt(plaintext, {
                scheme: options.scheme,
                keyId: options.keyId,
                aad: options.aad ?? legacy.aad,
                signal: options.signal,
            });
            return {
                status: "migrated",
                from: "vault-aes-256-gcm",
                to: "pqc-envelope",
                envelope: migrated,
            };
        } catch (error) {
            return this.failedMigration("vault-aes-256-gcm", error);
        }
    }

    async migrateMany(envelopes: unknown[], options: PqcMigrationOptions = {}): Promise<PqcMigrationReport> {
        this.assertEnabled();
        const report: PqcMigrationReport = {
            total: envelopes.length,
            migrated: 0,
            skipped: 0,
            unchanged: 0,
            failed: 0,
            failures: {},
            results: [],
        };
        for (const envelope of envelopes) {
            let result: PqcMigrationResult;
            try {
                result = await this.migrate(envelope, options);
            } catch (error) {
                result = this.failedMigration("unknown", error);
            }
            report.results.push(result);
            if (result.status === "migrated") report.migrated += 1;
            else if (result.status === "unchanged") report.unchanged += 1;
            else if (result.status === "skipped") report.skipped += 1;
            else {
                report.failed += 1;
                const code = result.code || "PQC_MIGRATION_FAILED";
                report.failures[code] = (report.failures[code] ?? 0) + 1;
            }
        }
        return report;
    }

    protected failedMigration(from: PqcMigrationResult["from"], error: unknown): PqcMigrationResult {
        const pqcError = asPqcError(error, "PQC_MIGRATION_FAILED");
        return {
            status: "failed",
            from,
            to: "pqc-envelope",
            code: pqcError.code,
            message: pqcError.message,
        };
    }

    protected parseLegacyEnvelope(value: unknown): VaultEnvelope {
        let input: any = value;
        if (typeof input === "string") {
            try {
                input = JSON.parse(input);
            } catch (error) {
                throw new PqcError("PQC_ENVELOPE_INVALID", "The legacy envelope is not valid JSON", { cause: error });
            }
        }
        if (
            !input ||
            typeof input !== "object" ||
            input.v !== 1 ||
            input.algorithm !== "aes-256-gcm" ||
            typeof input.keyId !== "string" ||
            !Number.isInteger(input.keyVersion) ||
            typeof input.iv !== "string" ||
            typeof input.tag !== "string" ||
            typeof input.ciphertext !== "string"
        ) {
            throw new PqcError("PQC_ENVELOPE_INVALID", "The value is not a valid Vault AES-GCM envelope");
        }
        return input as VaultEnvelope;
    }

    protected async legacyDecrypt(envelope: unknown, aad?: string, signal?: AbortSignal): Promise<Uint8Array> {
        if (!this.config.allowLegacyDecrypt) {
            throw new PqcError(
                "PQC_LEGACY_DISABLED",
                "Legacy Vault envelopes are refused because pqc.allowLegacyDecrypt is false",
            );
        }
        return this.legacyDecryptValue(envelope, aad, signal);
    }

    protected async legacyDecryptValue(envelope: unknown, aad?: string, signal?: AbortSignal): Promise<Uint8Array> {
        throwIfAborted(signal);
        const legacy = this.parseLegacyEnvelope(envelope);
        try {
            return await this.vault.decrypt(legacy, { aad });
        } catch (error: any) {
            const code = error?.code;
            if (code === "VAULT_KEY_NOT_FOUND") {
                throw new PqcError("PQC_KEY_NOT_FOUND", "The legacy vault key was not found", { cause: error });
            }
            if (aad) {
                throw new PqcError("PQC_AAD_MISMATCH", "The legacy envelope authentication failed", { cause: error });
            }
            throw new PqcError("PQC_DECRYPT_FAILED", "The legacy envelope could not be decrypted", { cause: error });
        }
    }

    async health(): Promise<PqcHealth> {
        if (!this.config.enabled) {
            return {
                status: "down",
                enabled: false,
                provider: this.provider.name,
                schemes: [],
                signatures: [],
                keys: 0,
                reason: "PQC is disabled",
                code: "PQC_DISABLED",
            };
        }
        try {
            await this.provider.ready?.();
            const capabilities = this.provider.capabilities();
            const records = await this.keyring.records();
            const active = records.some((record) => record.status === "active");
            return {
                status: active || this.config.defaultKeyId ? "ok" : "degraded",
                enabled: true,
                provider: this.provider.name,
                ...(this.provider.version ? { providerVersion: this.provider.version } : {}),
                schemes: [...PQC_SCHEME_IDS],
                signatures: capabilities.signature,
                keys: records.length,
                ...(active || this.config.defaultKeyId ? {} : { reason: "No active PQC key yet", code: "PQC_NO_KEY" }),
            };
        } catch (error) {
            const pqcError = asPqcError(error, "PQC_PROVIDER_UNAVAILABLE");
            return {
                status: "down",
                enabled: true,
                provider: this.provider.name,
                schemes: [],
                signatures: [],
                keys: 0,
                reason: pqcError.message,
                code: pqcError.code,
            };
        }
    }

    async diagnostics(): Promise<PqcDiagnostic[]> {
        const health = await this.health();
        return buildPqcDiagnostics({
            enabled: this.config.enabled,
            provider: this.provider.name,
            providerReady: health.status !== "down",
            ...(health.status === "down" && health.code
                ? { providerError: { code: health.code, message: health.reason } }
                : {}),
            keys: health.keys,
            hasDefaultKeyId: Boolean(this.config.defaultKeyId),
            enforceHybrid: this.config.enforceHybrid,
            allowLegacyDecrypt: this.config.allowLegacyDecrypt,
        });
    }

    metricsSnapshot(): PqcMetricsSnapshot {
        return this.metrics.snapshot();
    }

    manifest(): PqcManifestSection {
        const capabilities = this.provider.capabilities();
        return {
            enabled: this.config.enabled,
            provider: this.provider.name,
            ...(this.provider.version ? { providerVersion: this.provider.version } : {}),
            schemes: [...PQC_SCHEME_IDS],
            signatures: capabilities.signature,
            enforceHybrid: this.config.enforceHybrid,
            allowLegacyDecrypt: this.config.allowLegacyDecrypt,
            defaultScheme: this.config.defaultScheme,
            defaultSignature: this.config.defaultSignature,
            keys: this.cachedRecords().map((record) => ({
                id: record.id,
                version: record.version,
                usage: record.usage,
                algorithm: record.algorithm,
                status: record.status,
                createdAt: record.createdAt,
                hasPublicKey: Boolean(record.publicKey),
            })),
        };
    }

    async close(): Promise<void> {
        await this.provider.close?.();
    }
}
