/**
 * Post-quantum cryptography contracts (spec 011).
 *
 * The module is opt-in: nothing here imports an optional dependency. The
 * provider layer loads `@noble/post-quantum` lazily, only when PQC is enabled
 * and an operation actually needs it.
 */
import type {TSchema} from "@sinclair/typebox";

/** Individual KEM primitives and the hybrid composition used by envelopes. */
export type PqcKemAlgorithm =
    | "x25519"
    | "ml-kem-768"
    | "ml-kem-1024"
    | "x25519+ml-kem-768"
    | "x25519+ml-kem-1024";

/** Detached signature algorithms exposed by the module. */
export type PqcSignatureAlgorithm =
    | "ml-dsa-44"
    | "ml-dsa-65"
    | "ml-dsa-87"
    | "slh-dsa-sha2-128f"
    | "slh-dsa-sha2-128s"
    | "slh-dsa-sha2-192s"
    | "slh-dsa-sha2-256s";

/** Symmetric data-encapsulation mechanism. */
export type PqcDemAlgorithm = "aes-256-gcm";

/** Any algorithm selectable by the provider contract. */
export type PqcAlgorithm = PqcKemAlgorithm | PqcSignatureAlgorithm;

/** Envelope compositions. Changing a composition requires a new identifier. */
export type PqcScheme = "hybrid-x25519-ml-kem-768" | "ml-kem-768" | "ml-kem-1024";

export type PqcAlgorithmFamily = "kem" | "signature" | "dem";

export type PqcKeyUsage = "encryption" | "kem" | "signature";

export type PqcKeyStatus = "active" | "retired" | "revoked" | "destroyed";

export interface PqcAlgorithmInfo {
    id: PqcAlgorithm;
    family: PqcAlgorithmFamily;
    /** Standard or recommendation the parameter set comes from. */
    standard: string;
    securityLevel?: number;
    /** `true` only when the active provider really supports the algorithm. */
    available: boolean;
}

export interface PqcSchemeInfo {
    id: PqcScheme;
    kem: PqcKemAlgorithm;
    dem: PqcDemAlgorithm;
    hybrid: boolean;
    version: 1;
}

/** Self-describing, algorithm-agile envelope. */
export interface PqcEnvelope {
    v: 1;
    kind: "pqc-envelope";
    scheme: PqcScheme;
    kem: PqcKemAlgorithm;
    dem: PqcDemAlgorithm;
    keyId: string;
    keyVersion: number;
    encapsulation: string;
    salt: string;
    nonce: string;
    tag: string;
    ciphertext: string;
    createdAt: string;
}

/** Detached, versioned signature. */
export interface PqcSignature {
    v: 1;
    kind: "pqc-signature";
    algorithm: PqcSignatureAlgorithm;
    keyId: string;
    keyVersion: number;
    signature: string;
    createdAt: string;
}

export interface PqcKeyRecord {
    id: string;
    version: number;
    usage: PqcKeyUsage;
    algorithm: PqcAlgorithm;
    status: PqcKeyStatus;
    /** base64url public key, never secret material. */
    publicKey?: string;
    createdAt: string;
    rotatedAt?: string;
    revokedAt?: string;
    destroyedAt?: string;
    metadata?: Record<string, unknown>;
}

export interface PqcKeyPair extends PqcKeyRecord {
    publicKey: string;
}

export interface PqcConfig {
    /** PQC is disabled by default. @default false */
    enabled?: boolean;
    /** `auto`, `webcrypto`, `noble` or a registered provider name. @default 'auto' */
    provider?: string;
    /** @default 'hybrid-x25519-ml-kem-768' */
    defaultScheme?: PqcScheme;
    /** @default 'ml-dsa-65' */
    defaultSignature?: PqcSignatureAlgorithm;
    /** Refuse pure ML-KEM envelopes. @default false */
    enforceHybrid?: boolean;
    /** Read Vault AES-GCM envelopes. @default false */
    allowLegacyDecrypt?: boolean;
    /** Default KEM key id, created lazily on first use. */
    defaultKeyId?: string;
    /** Maximum in-memory plaintext size. @default 16777216 */
    maxPayloadBytes?: number;
}

export interface ResolvedPqcConfig extends Required<Omit<PqcConfig, "defaultKeyId">> {
    defaultKeyId?: string;
}

export interface PqcEncryptOptions {
    scheme?: PqcScheme;
    keyId?: string;
    aad?: string;
    signal?: AbortSignal;
}

export interface PqcDecryptOptions {
    aad?: string;
    signal?: AbortSignal;
}

export interface PqcSealOptions extends PqcEncryptOptions {
    contract?: TSchema;
}

export interface PqcOpenOptions extends PqcDecryptOptions {
    contract?: TSchema;
}

export interface PqcSignOptions {
    algorithm?: PqcSignatureAlgorithm;
    keyId?: string;
    signal?: AbortSignal;
}

export interface PqcVerifyOptions {
    keyId?: string;
    keyVersion?: number;
    /** base64url public key, useful to verify in another process. */
    publicKey?: string;
    signal?: AbortSignal;
}

export interface PqcGenerateKeyOptions {
    usage: PqcKeyUsage;
    algorithm: PqcAlgorithm;
    keyId?: string;
    metadata?: Record<string, unknown>;
    signal?: AbortSignal;
}

export interface PqcRotateOptions {
    keyId: string;
    signal?: AbortSignal;
}

export interface PqcRevokeOptions {
    keyId: string;
    version?: number;
    signal?: AbortSignal;
}

export interface PqcShredOptions {
    keyId: string;
    version?: number;
    signal?: AbortSignal;
}

export interface PqcExportPublicKeyOptions {
    keyId?: string;
    version?: number;
    algorithm?: PqcAlgorithm;
    signal?: AbortSignal;
}

export interface PqcExportedPublicKey {
    algorithm: PqcAlgorithm;
    keyId: string;
    keyVersion: number;
    publicKey: string;
}

export interface PqcHealth {
    status: "ok" | "degraded" | "down";
    enabled: boolean;
    provider: string;
    providerVersion?: string;
    schemes: PqcScheme[];
    signatures: PqcSignatureAlgorithm[];
    keys: number;
    reason?: string;
    code?: string;
}

export interface PqcDiagnostic {
    code: string;
    severity: "error" | "warning" | "info";
    message: string;
    action?: string;
    operation?: string;
    algorithm?: string;
    keyId?: string;
}

export type PqcEnvelopeFormat = "pqc-envelope" | "pqc-signature" | "vault-aes-256-gcm" | "unknown";

export interface PqcInspection {
    format: PqcEnvelopeFormat;
    version?: number;
    scheme?: string;
    kem?: string;
    dem?: string;
    algorithm?: string;
    keyId?: string;
    keyVersion?: number;
    createdAt?: string;
    reason?: string;
}

export interface PqcMigrationOptions {
    aad?: string;
    scheme?: PqcScheme;
    keyId?: string;
    signal?: AbortSignal;
}

export interface PqcMigrationResult {
    status: "migrated" | "skipped" | "unchanged" | "failed";
    from: PqcEnvelopeFormat;
    to: PqcEnvelopeFormat;
    envelope?: PqcEnvelope | unknown;
    code?: string;
    message?: string;
}

export interface PqcMigrationReport {
    total: number;
    migrated: number;
    skipped: number;
    unchanged: number;
    failed: number;
    failures: Record<string, number>;
    results: PqcMigrationResult[];
}

export interface PqcMetricsSnapshot {
    counters: Record<string, number>;
    durations: Record<string, {count: number; totalMs: number; maxMs: number}>;
}

export interface PqcProviderCapabilities {
    provider: string;
    version?: string;
    algorithms: PqcAlgorithmInfo[];
    kem: PqcKemAlgorithm[];
    signature: PqcSignatureAlgorithm[];
}

/** Public service surface, injectable and usable without HTTP. */
export interface PqcServiceInterface {
    encrypt(plaintext: string | Uint8Array, options?: PqcEncryptOptions): Promise<PqcEnvelope>;
    decrypt(envelope: PqcEnvelope | unknown, options?: PqcDecryptOptions): Promise<Uint8Array>;
    decryptText(envelope: PqcEnvelope | unknown, options?: PqcDecryptOptions): Promise<string>;
    seal(value: unknown, options?: PqcSealOptions): Promise<PqcEnvelope>;
    open<T = unknown>(envelope: PqcEnvelope | unknown, options?: PqcOpenOptions): Promise<T>;
    sign(value: string | Uint8Array, options?: PqcSignOptions): Promise<PqcSignature>;
    verify(value: string | Uint8Array, signature: PqcSignature | unknown, options?: PqcVerifyOptions): Promise<boolean>;
    generateKeyPair(options: PqcGenerateKeyOptions): Promise<PqcKeyPair>;
    rotate(keyId: string, signal?: AbortSignal): Promise<PqcKeyRecord>;
    revoke(keyId: string, version?: number): Promise<boolean>;
    shred(keyId: string, version?: number): Promise<boolean>;
    exportPublicKey(options?: PqcExportPublicKeyOptions): Promise<PqcExportedPublicKey>;
    migrate(envelope: unknown, options?: PqcMigrationOptions): Promise<PqcMigrationResult>;
    migrateMany(envelopes: unknown[], options?: PqcMigrationOptions): Promise<PqcMigrationReport>;
    inspect(envelope: unknown): PqcInspection;
    records(): Promise<PqcKeyRecord[]>;
    health(): Promise<PqcHealth>;
}
