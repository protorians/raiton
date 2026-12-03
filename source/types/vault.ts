/**
 * Cryptographic vault contracts.
 *
 * Raiton exposes low-level hashing and signing helpers. The vault adds the
 * lifecycle layer required by real applications: named keys, versions,
 * envelope encryption, rotation, revocation and crypto-shredding.
 */

export type VaultKeyStatus = "active" | "retired" | "revoked";

export interface VaultKeyRecord {
    id: string;
    version: number;
    algorithm: "aes-256-gcm";
    status: VaultKeyStatus;
    createdAt: string;
    rotatedAt?: string;
    revokedAt?: string;
    metadata?: Record<string, unknown>;
}

export interface VaultKeyMaterial {
    record: VaultKeyRecord;
    secret: Uint8Array;
}

export interface VaultKeyProvider {
    readonly name: string;
    createKey(options?: {id?: string; metadata?: Record<string, unknown>}): Promise<VaultKeyRecord>;
    getKey(id: string, version?: number): Promise<VaultKeyMaterial | undefined>;
    rotateKey(id: string): Promise<VaultKeyRecord>;
    revokeKey(id: string, version?: number): Promise<boolean>;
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
    decrypt(envelope: VaultEnvelope, options?: {aad?: string}): Promise<Uint8Array>;
    decryptText(envelope: VaultEnvelope, options?: {aad?: string}): Promise<string>;
    sign(value: string | Uint8Array, options?: VaultSignOptions): Promise<string>;
    verify(value: string | Uint8Array, signature: string, options?: VaultSignOptions): Promise<boolean>;
    rotate(keyId: string): Promise<VaultKeyRecord>;
    shred(keyId: string): Promise<boolean>;
    health(): Promise<VaultHealth>;
}

export interface EncryptedFieldOptions {
    keyId?: string;
    aad?: string;
}
