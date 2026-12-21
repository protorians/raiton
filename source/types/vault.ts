/**
 * Cryptographic vault contracts.
 *
 * Raiton exposes low-level hashing and signing helpers. The vault adds the
 * lifecycle layer required by real applications: named keys, versions,
 * envelope encryption, rotation, revocation and crypto-shredding.
 *
 * Spec 011 extends the contract additively with post-quantum algorithms and
 * usages. Providers that only know AES-GCM keep working unchanged.
 */
import type { PqcAlgorithm, PqcKeyUsage, PqcScheme } from "./pqc.ts";

export type VaultKeyStatus = "active" | "retired" | "revoked" | "destroyed";

export type VaultKeyUsage = PqcKeyUsage;

export type VaultKeyAlgorithm = "aes-256-gcm" | PqcAlgorithm;

export interface VaultKeyRecord {
    id: string;
    version: number;
    algorithm: VaultKeyAlgorithm;
    status: VaultKeyStatus;
    usage?: VaultKeyUsage;
    /** base64url public key. Secret material never appears here. */
    publicKey?: string;
    createdAt: string;
    rotatedAt?: string;
    revokedAt?: string;
    destroyedAt?: string;
    metadata?: Record<string, unknown>;
}

export interface VaultKeyMaterial {
    record: VaultKeyRecord;
    secret: Uint8Array;
    publicKey?: Uint8Array;
}

export interface VaultCreateKeyOptions {
    id?: string;
    metadata?: Record<string, unknown>;
    /** Additive PQC options; omitted means the historical AES-GCM behavior. */
    algorithm?: VaultKeyAlgorithm;
    usage?: VaultKeyUsage;
    secret?: Uint8Array;
    publicKey?: Uint8Array;
}

export interface VaultRotateKeyOptions {
    algorithm?: VaultKeyAlgorithm;
    usage?: VaultKeyUsage;
    secret?: Uint8Array;
    publicKey?: Uint8Array;
    metadata?: Record<string, unknown>;
}

export interface VaultKeyProvider {
    readonly name: string;
    createKey(options?: VaultCreateKeyOptions): Promise<VaultKeyRecord>;
    getKey(id: string, version?: number): Promise<VaultKeyMaterial | undefined>;
    rotateKey(id: string, options?: VaultRotateKeyOptions): Promise<VaultKeyRecord>;
    revokeKey(id: string, version?: number): Promise<boolean>;
    /** Optional; providers without it fall back to revocation. */
    shredKey?(id: string, version?: number): Promise<boolean>;
    listKeys(): Promise<VaultKeyRecord[]>;
    close?(): void | Promise<void>;
}

export interface VaultEnvelope {
    /** Envelope format version. */
    v: 1;
    keyId: string;
    keyVersion: number;
    algorithm: "aes-256-gcm";
    iv: string;
    tag: string;
    ciphertext: string;
    aad?: string;
    createdAt?: string;
}

export interface VaultEncryptOptions {
    keyId?: string;
    aad?: string;
}

export interface VaultSignOptions {
    keyId?: string;
    algorithm?: "hmac-sha256";
}

export interface VaultConfig {
    enabled?: boolean;
    /** Provider name. `local` ships with the framework, production uses KMS. */
    provider?: string;
    /** Environment variable holding the local master key. */
    masterKeyEnv?: string;
    /** Default key identifier used by `encrypt()` and `sign()`. */
    defaultKeyId?: string;
    /** Optional automatic rotation window, in days. */
    rotationDays?: number;
    /** Prefix applied to generated key identifiers. */
    keyPrefix?: string;
}

export interface VaultHealth {
    status: "ok" | "degraded" | "down";
    provider: string;
    keys: number;
    message?: string;
}

export interface VaultService {
    readonly provider: VaultKeyProvider;
    encrypt(plaintext: string | Uint8Array, options?: VaultEncryptOptions): Promise<VaultEnvelope>;
    decrypt(envelope: VaultEnvelope, options?: { aad?: string }): Promise<Uint8Array>;
    decryptText(envelope: VaultEnvelope, options?: { aad?: string }): Promise<string>;
    sign(value: string | Uint8Array, options?: VaultSignOptions): Promise<string>;
    verify(value: string | Uint8Array, signature: string, options?: VaultSignOptions): Promise<boolean>;
    rotate(keyId: string): Promise<VaultKeyRecord>;
    shred(keyId: string): Promise<boolean>;
    health(): Promise<VaultHealth>;
}

export interface EncryptedFieldOptions {
    keyId?: string;
    aad?: string;
    /** Per-field encryption scheme. Defaults to the historical vault AES-GCM. */
    scheme?: "vault" | "pqc";
    /** PQC envelope scheme used when `scheme: "pqc"`. */
    pqcScheme?: PqcScheme;
    /** Context object converted to a canonical AAD when `aad` is omitted. */
    aadContext?: Record<string, unknown>;
}
