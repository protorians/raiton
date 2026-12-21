import type { PqcAlgorithm, PqcKemAlgorithm, PqcProviderCapabilities, PqcSignatureAlgorithm } from "../../types/pqc.ts";
import { algorithmInfo, PQC_ALGORITHM_META, isKemAlgorithm } from "./constants.ts";
import { assertKnownAlgorithm, exportPublicKeyValue, importPublicKeyValue, type PqcProvider } from "./provider.ts";
import { PqcError, throwIfAborted } from "./errors.ts";
import { x25519Generate, x25519Shared } from "./crypto.ts";
import { wipe } from "./bytes.ts";

/**
 * Native WebCrypto provider.
 *
 * X25519 is available on modern Bun/Node/Deno runtimes and is used by the
 * hybrid scheme. Native ML-KEM/ML-DSA/SLH-DSA WebCrypto entry points are not
 * yet portable across those runtimes, so this provider only advertises what it
 * can actually execute. `auto` falls back to the audited noble provider for
 * post-quantum primitives instead of pretending they are supported.
 */
export class WebCryptoPqcProvider implements PqcProvider {
    public readonly name = "webcrypto";
    public version?: string;

    protected detected = false;
    protected supportsX25519 = false;

    async ready(): Promise<void> {
        if (this.detected) return;
        this.detected = true;
        try {
            const pair = await x25519Generate();
            this.supportsX25519 = pair.publicKey.length === PQC_ALGORITHM_META.x25519.publicKeyBytes;
            wipe(pair.secretKey);
        } catch {
            this.supportsX25519 = false;
        }
        this.version = "webcrypto";
    }

    capabilities(): PqcProviderCapabilities {
        const algorithms: PqcAlgorithm[] = this.supportsX25519 ? ["x25519"] : [];
        return {
            provider: this.name,
            version: this.version,
            algorithms: algorithms.map((algorithm) => algorithmInfo(algorithm, true)),
            kem: algorithms.filter(isKemAlgorithm) as PqcKemAlgorithm[],
            signature: [] as PqcSignatureAlgorithm[],
        };
    }

    async generateKeyPair(
        algorithm: PqcAlgorithm,
        options: { signal?: AbortSignal } = {},
    ): Promise<{ publicKey: Uint8Array; secretKey: Uint8Array }> {
        await this.ready();
        throwIfAborted(options.signal);
        assertKnownAlgorithm(algorithm);
        if (algorithm !== "x25519" || !this.supportsX25519) {
            throw new PqcError(
                "PQC_ALGORITHM_UNAVAILABLE",
                `WebCrypto does not support "${algorithm}" on this runtime`,
                { details: { provider: this.name, algorithm } },
            );
        }
        return x25519Generate({ signal: options.signal });
    }

    async encapsulate(
        algorithm: PqcKemAlgorithm,
        publicKey: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<{ ciphertext: Uint8Array; sharedSecret: Uint8Array }> {
        await this.ready();
        throwIfAborted(options.signal);
        if (algorithm !== "x25519" || !this.supportsX25519) {
            throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", `WebCrypto does not support KEM "${algorithm}"`);
        }
        const ephemeral = await x25519Generate({ signal: options.signal });
        try {
            const sharedSecret = await x25519Shared(ephemeral.secretKey, publicKey, { signal: options.signal });
            return { ciphertext: ephemeral.publicKey, sharedSecret };
        } finally {
            wipe(ephemeral.secretKey);
        }
    }

    async decapsulate(
        algorithm: PqcKemAlgorithm,
        secretKey: Uint8Array,
        ciphertext: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<Uint8Array> {
        await this.ready();
        throwIfAborted(options.signal);
        if (algorithm !== "x25519" || !this.supportsX25519) {
            throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", `WebCrypto does not support KEM "${algorithm}"`);
        }
        return x25519Shared(secretKey, ciphertext, { signal: options.signal });
    }

    async sign(
        algorithm: PqcSignatureAlgorithm,
        _secretKey: Uint8Array,
        _message: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<Uint8Array> {
        throwIfAborted(options.signal);
        throw new PqcError(
            "PQC_ALGORITHM_UNAVAILABLE",
            `WebCrypto does not support signature algorithm "${algorithm}"`,
        );
    }

    async verify(
        algorithm: PqcSignatureAlgorithm,
        _publicKey: Uint8Array,
        _message: Uint8Array,
        _signature: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<boolean> {
        throwIfAborted(options.signal);
        throw new PqcError(
            "PQC_ALGORITHM_UNAVAILABLE",
            `WebCrypto does not support signature algorithm "${algorithm}"`,
        );
    }

    exportPublicKey(algorithm: PqcAlgorithm, publicKey: Uint8Array): string {
        return exportPublicKeyValue(algorithm, publicKey);
    }

    importPublicKey(algorithm: PqcAlgorithm, encoded: string): Uint8Array {
        return importPublicKeyValue(algorithm, encoded);
    }
}
