import type { PqcAlgorithm, PqcKemAlgorithm, PqcProviderCapabilities, PqcSignatureAlgorithm } from "../../types/pqc.ts";
import { PQC_ALGORITHM_META, isKemAlgorithm, isPqcAlgorithm, isSignatureAlgorithm } from "./constants.ts";
import { PqcError, throwIfAborted } from "./errors.ts";
import { decodeBase64Url, encodeBase64Url } from "./bytes.ts";

export type PqcCapabilities = PqcProviderCapabilities;

/**
 * Provider contract for audited/native cryptography.
 *
 * Raiton never implements primitives itself. WebCrypto or an audited optional
 * package performs every operation; this interface only describes the
 * capability and key-format boundary.
 */
export interface PqcProvider {
    readonly name: string;
    readonly version?: string;
    /** Load optional modules and detect real capabilities. */
    ready?(): Promise<void>;
    capabilities(): PqcCapabilities;
    generateKeyPair(
        algorithm: PqcAlgorithm,
        options?: { signal?: AbortSignal },
    ): Promise<{ publicKey: Uint8Array; secretKey: Uint8Array }>;
    encapsulate(
        algorithm: PqcKemAlgorithm,
        publicKey: Uint8Array,
        options?: { signal?: AbortSignal },
    ): Promise<{ ciphertext: Uint8Array; sharedSecret: Uint8Array }>;
    decapsulate(
        algorithm: PqcKemAlgorithm,
        secretKey: Uint8Array,
        ciphertext: Uint8Array,
        options?: { signal?: AbortSignal },
    ): Promise<Uint8Array>;
    sign(
        algorithm: PqcSignatureAlgorithm,
        secretKey: Uint8Array,
        message: Uint8Array,
        options?: { signal?: AbortSignal },
    ): Promise<Uint8Array>;
    verify(
        algorithm: PqcSignatureAlgorithm,
        publicKey: Uint8Array,
        message: Uint8Array,
        signature: Uint8Array,
        options?: { signal?: AbortSignal },
    ): Promise<boolean>;
    exportPublicKey(algorithm: PqcAlgorithm, publicKey: Uint8Array): string;
    importPublicKey(algorithm: PqcAlgorithm, encoded: string): Uint8Array;
    close?(): void | Promise<void>;
}

export function assertKnownAlgorithm(algorithm: unknown): asserts algorithm is PqcAlgorithm {
    if (!isPqcAlgorithm(algorithm)) {
        throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unknown PQC algorithm "${String(algorithm)}"`, {
            details: {
                supported: Object.keys(PQC_ALGORITHM_META),
            },
        });
    }
}

export function assertKemAlgorithm(algorithm: unknown): asserts algorithm is PqcKemAlgorithm {
    if (!isKemAlgorithm(algorithm)) {
        throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${String(algorithm)}" is not a KEM algorithm`, {
            details: {
                supported: Object.keys(PQC_ALGORITHM_META).filter(
                    (key) => PQC_ALGORITHM_META[key as PqcAlgorithm].family === "kem",
                ),
            },
        });
    }
}

export function assertSignatureAlgorithm(algorithm: unknown): asserts algorithm is PqcSignatureAlgorithm {
    if (!isSignatureAlgorithm(algorithm)) {
        throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${String(algorithm)}" is not a signature algorithm`, {
            details: {
                supported: Object.keys(PQC_ALGORITHM_META).filter(
                    (key) => PQC_ALGORITHM_META[key as PqcAlgorithm].family === "signature",
                ),
            },
        });
    }
}

export function assertProviderSupports(provider: PqcProvider, algorithm: PqcAlgorithm): void {
    const capabilities = provider.capabilities();
    if (!capabilities.algorithms.some((item) => item.id === algorithm && item.available)) {
        throw new PqcError(
            "PQC_ALGORITHM_UNAVAILABLE",
            `Provider "${provider.name}" does not support algorithm "${algorithm}"`,
            { details: { algorithm, provider: provider.name } },
        );
    }
}

export function validatePublicKeyLength(algorithm: PqcAlgorithm, publicKey: Uint8Array): void {
    const expected = PQC_ALGORITHM_META[algorithm].publicKeyBytes;
    if (publicKey.length !== expected) {
        throw new PqcError("PQC_PUBLIC_KEY_INVALID", `Public key for "${algorithm}" must be ${expected} bytes`, {
            details: { algorithm, length: publicKey.length, expected },
        });
    }
}

export function exportPublicKeyValue(algorithm: PqcAlgorithm, publicKey: Uint8Array): string {
    assertKnownAlgorithm(algorithm);
    validatePublicKeyLength(algorithm, publicKey);
    return encodeBase64Url(publicKey);
}

export function importPublicKeyValue(algorithm: PqcAlgorithm, encoded: string): Uint8Array {
    assertKnownAlgorithm(algorithm);
    let bytes: Uint8Array;
    try {
        bytes = decodeBase64Url(encoded);
    } catch (error) {
        throw new PqcError("PQC_PUBLIC_KEY_INVALID", "Public key is not valid base64url", { cause: error });
    }
    validatePublicKeyLength(algorithm, bytes);
    return bytes;
}

export function checkAbort(signal?: AbortSignal): void {
    throwIfAborted(signal);
}
