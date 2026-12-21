import type { PqcAlgorithm, PqcKemAlgorithm, PqcProviderCapabilities, PqcSignatureAlgorithm } from "../../types/pqc.ts";
import {
    PQC_ALGORITHM_META,
    PQC_KEM_ALGORITHMS,
    PQC_SIGNATURE_ALGORITHMS,
    algorithmInfo,
    isKemAlgorithm,
    isSignatureAlgorithm,
} from "./constants.ts";
import { assertKnownAlgorithm, exportPublicKeyValue, importPublicKeyValue, type PqcProvider } from "./provider.ts";
import { PqcError, throwIfAborted } from "./errors.ts";
import { concatBytes, decodeParts, encodeParts, wipe } from "./bytes.ts";
import { x25519Generate, x25519Shared } from "./crypto.ts";

const COMPOSITE = new Set<PqcKemAlgorithm>(["x25519+ml-kem-768", "x25519+ml-kem-1024"]);

interface NobleModules {
    kem: Record<string, any>;
    dsa: Record<string, any>;
    slh: Record<string, any>;
}

function kemFor(modules: NobleModules, algorithm: PqcKemAlgorithm): any {
    switch (algorithm) {
        case "ml-kem-768":
            return modules.kem.ml_kem768;
        case "ml-kem-1024":
            return modules.kem.ml_kem1024;
        default:
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unsupported ML-KEM algorithm "${algorithm}"`);
    }
}

function signerFor(modules: NobleModules, algorithm: PqcSignatureAlgorithm): any {
    switch (algorithm) {
        case "ml-dsa-44":
            return modules.dsa.ml_dsa44;
        case "ml-dsa-65":
            return modules.dsa.ml_dsa65;
        case "ml-dsa-87":
            return modules.dsa.ml_dsa87;
        case "slh-dsa-sha2-128f":
            return modules.slh.slh_dsa_sha2_128f;
        case "slh-dsa-sha2-128s":
            return modules.slh.slh_dsa_sha2_128s;
        case "slh-dsa-sha2-192s":
            return modules.slh.slh_dsa_sha2_192s;
        case "slh-dsa-sha2-256s":
            return modules.slh.slh_dsa_sha2_256s;
        default:
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unsupported signature algorithm "${algorithm}"`);
    }
}

function splitComposite(algorithm: PqcKemAlgorithm): [PqcKemAlgorithm, PqcKemAlgorithm] {
    if (algorithm === "x25519+ml-kem-768") return ["x25519", "ml-kem-768"];
    if (algorithm === "x25519+ml-kem-1024") return ["x25519", "ml-kem-1024"];
    throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${algorithm}" is not a composite KEM`);
}

/**
 * Audited optional provider backed by `@noble/post-quantum`.
 *
 * The package is imported dynamically on `ready()`: disabled installations
 * never load it, and a missing dependency produces one actionable error.
 */
export class NoblePqcProvider implements PqcProvider {
    public readonly name = "noble";
    public version?: string;

    protected modules: NobleModules | null = null;
    protected loaded = false;

    async ready(): Promise<void> {
        if (this.loaded) return;
        try {
            const [kem, dsa, slh] = await Promise.all([
                import("@noble/post-quantum/ml-kem.js"),
                import("@noble/post-quantum/ml-dsa.js"),
                import("@noble/post-quantum/slh-dsa.js"),
            ]);
            this.modules = {
                kem: kem as any,
                dsa: dsa as any,
                slh: slh as any,
            };
            this.version = "0.7.1";
            this.loaded = true;
        } catch (error) {
            throw new PqcError(
                "PQC_DEPENDENCY_MISSING",
                "The optional dependency @noble/post-quantum is not installed",
                {
                    cause: error,
                    details: {
                        action: "Run `bun add @noble/post-quantum` (or `npm install @noble/post-quantum`), then restart.",
                    },
                },
            );
        }
    }

    capabilities(): PqcProviderCapabilities {
        const algorithms = (
            this.loaded ? [...PQC_KEM_ALGORITHMS, ...PQC_SIGNATURE_ALGORITHMS] : ["x25519"]
        ) as PqcAlgorithm[];
        return {
            provider: this.name,
            version: this.version,
            algorithms: algorithms.map((algorithm) => algorithmInfo(algorithm, true)),
            kem: PQC_KEM_ALGORITHMS.filter((algorithm) => algorithms.includes(algorithm)),
            signature: PQC_SIGNATURE_ALGORITHMS.filter((algorithm) => algorithms.includes(algorithm)),
        };
    }

    protected requireModules(): NobleModules {
        if (!this.modules) {
            throw new PqcError("PQC_DEPENDENCY_MISSING", "The PQC provider is not ready");
        }
        return this.modules;
    }

    async generateKeyPair(
        algorithm: PqcAlgorithm,
        options: { signal?: AbortSignal } = {},
    ): Promise<{ publicKey: Uint8Array; secretKey: Uint8Array }> {
        await this.ready();
        throwIfAborted(options.signal);
        assertKnownAlgorithm(algorithm);

        if (algorithm === "x25519") {
            const pair = await x25519Generate({ signal: options.signal });
            return pair;
        }

        if (COMPOSITE.has(algorithm as PqcKemAlgorithm)) {
            const [left, right] = splitComposite(algorithm as PqcKemAlgorithm);
            const leftPair = await this.generateKeyPair(left, options);
            const rightPair = await this.generateKeyPair(right, options);
            try {
                return {
                    publicKey: encodeParts([leftPair.publicKey, rightPair.publicKey]),
                    secretKey: encodeParts([leftPair.secretKey, rightPair.secretKey]),
                };
            } finally {
                wipe(leftPair.secretKey);
                wipe(rightPair.secretKey);
            }
        }

        if (isKemAlgorithm(algorithm)) {
            const kem = kemFor(this.requireModules(), algorithm);
            const pair = kem.keygen();
            return {
                publicKey: new Uint8Array(pair.publicKey),
                secretKey: new Uint8Array(pair.secretKey),
            };
        }

        if (isSignatureAlgorithm(algorithm)) {
            const signer = signerFor(this.requireModules(), algorithm);
            const pair = signer.keygen();
            return {
                publicKey: new Uint8Array(pair.publicKey),
                secretKey: new Uint8Array(pair.secretKey),
            };
        }

        throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unsupported algorithm "${algorithm}"`);
    }

    async encapsulate(
        algorithm: PqcKemAlgorithm,
        publicKey: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<{ ciphertext: Uint8Array; sharedSecret: Uint8Array }> {
        await this.ready();
        throwIfAborted(options.signal);
        if (!isKemAlgorithm(algorithm)) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${algorithm}" is not a KEM algorithm`);
        }

        const expected = PQC_ALGORITHM_META[algorithm].publicKeyBytes;
        if (publicKey.length !== expected) {
            throw new PqcError("PQC_PUBLIC_KEY_INVALID", `Public key for "${algorithm}" must be ${expected} bytes`);
        }

        if (algorithm === "x25519") {
            const ephemeral = await x25519Generate({ signal: options.signal });
            try {
                const sharedSecret = await x25519Shared(ephemeral.secretKey, publicKey, { signal: options.signal });
                return { ciphertext: ephemeral.publicKey, sharedSecret };
            } finally {
                wipe(ephemeral.secretKey);
            }
        }

        if (COMPOSITE.has(algorithm)) {
            const [left, right] = splitComposite(algorithm);
            const [leftPublic, rightPublic] = decodeParts(publicKey, 2);
            const leftResult = await this.encapsulate(left, leftPublic, options);
            const rightResult = await this.encapsulate(right, rightPublic, options);
            try {
                return {
                    ciphertext: encodeParts([leftResult.ciphertext, rightResult.ciphertext]),
                    // Concatenating both shared secrets keeps failure of either
                    // component fatal: HKDF still needs the full 64-byte input.
                    sharedSecret: concatBytes([leftResult.sharedSecret, rightResult.sharedSecret]),
                };
            } finally {
                wipe(leftResult.sharedSecret);
                wipe(rightResult.sharedSecret);
            }
        }

        const kem = kemFor(this.requireModules(), algorithm);
        const result = kem.encapsulate(publicKey);
        return {
            ciphertext: new Uint8Array(result.cipherText),
            sharedSecret: new Uint8Array(result.sharedSecret),
        };
    }

    async decapsulate(
        algorithm: PqcKemAlgorithm,
        secretKey: Uint8Array,
        ciphertext: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<Uint8Array> {
        await this.ready();
        throwIfAborted(options.signal);
        if (!isKemAlgorithm(algorithm)) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${algorithm}" is not a KEM algorithm`);
        }

        if (algorithm === "x25519") {
            return x25519Shared(secretKey, ciphertext, { signal: options.signal });
        }

        if (COMPOSITE.has(algorithm)) {
            const [left, right] = splitComposite(algorithm);
            const [leftSecret, rightSecret] = decodeParts(secretKey, 2);
            const [leftCiphertext, rightCiphertext] = decodeParts(ciphertext, 2);
            const leftShared = await this.decapsulate(left, leftSecret, leftCiphertext, options);
            let rightShared: Uint8Array | undefined;
            try {
                rightShared = await this.decapsulate(right, rightSecret, rightCiphertext, options);
                return concatBytes([leftShared, rightShared]);
            } finally {
                wipe(leftShared);
                wipe(rightShared);
            }
        }

        const kem = kemFor(this.requireModules(), algorithm);
        return new Uint8Array(kem.decapsulate(ciphertext, secretKey));
    }

    async sign(
        algorithm: PqcSignatureAlgorithm,
        secretKey: Uint8Array,
        message: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<Uint8Array> {
        await this.ready();
        throwIfAborted(options.signal);
        if (!isSignatureAlgorithm(algorithm)) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${algorithm}" is not a signature algorithm`);
        }
        const signer = signerFor(this.requireModules(), algorithm);
        throwIfAborted(options.signal);
        return new Uint8Array(signer.sign(message, secretKey));
    }

    async verify(
        algorithm: PqcSignatureAlgorithm,
        publicKey: Uint8Array,
        message: Uint8Array,
        signature: Uint8Array,
        options: { signal?: AbortSignal } = {},
    ): Promise<boolean> {
        await this.ready();
        throwIfAborted(options.signal);
        if (!isSignatureAlgorithm(algorithm)) {
            throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Algorithm "${algorithm}" is not a signature algorithm`);
        }
        const expected = PQC_ALGORITHM_META[algorithm].signatureBytes;
        if (expected !== undefined && signature.length !== expected) return false;
        try {
            const signer = signerFor(this.requireModules(), algorithm);
            return signer.verify(signature, message, publicKey) === true;
        } catch {
            return false;
        }
    }

    exportPublicKey(algorithm: PqcAlgorithm, publicKey: Uint8Array): string {
        return exportPublicKeyValue(algorithm, publicKey);
    }

    importPublicKey(algorithm: PqcAlgorithm, encoded: string): Uint8Array {
        return importPublicKeyValue(algorithm, encoded);
    }

    async close(): Promise<void> {
        this.modules = null;
        this.loaded = false;
    }
}
