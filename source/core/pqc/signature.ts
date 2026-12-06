import type {PqcSignature, PqcSignatureAlgorithm} from "../../types/pqc.ts";
import {
    PQC_ALGORITHM_META,
    PQC_SIGNATURE_ALGORITHMS,
    PQC_SIGNATURE_DOMAIN,
    PQC_SIGNATURE_VERSION,
    isSignatureAlgorithm,
} from "./constants.ts";
import {PqcError} from "./errors.ts";
import {asBytes, decodeBase64Url, encodeBase64Url, isBase64Url, utf8} from "./bytes.ts";

export interface BuildSignatureOptions {
    algorithm: PqcSignatureAlgorithm;
    keyId: string;
    keyVersion: number;
    signature: Uint8Array;
}

/** Stable detached-signature object. */
export function buildSignature(options: BuildSignatureOptions): PqcSignature {
    return {
        v: PQC_SIGNATURE_VERSION,
        kind: "pqc-signature",
        algorithm: options.algorithm,
        keyId: options.keyId,
        keyVersion: options.keyVersion,
        signature: encodeBase64Url(options.signature),
        createdAt: new Date().toISOString(),
    };
}

export function parsePqcSignature(value: unknown): PqcSignature {
    let input: any = value;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch (error) {
            throw new PqcError("PQC_SIGNATURE_MALFORMED", "The signature is not valid JSON", {cause: error});
        }
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", "The signature must be an object");
    }
    if (input.v !== PQC_SIGNATURE_VERSION) {
        throw new PqcError(
            "PQC_SIGNATURE_MALFORMED",
            `Signature version "${String(input.v)}" is not supported`,
            {details: {supported: [PQC_SIGNATURE_VERSION]}},
        );
    }
    if (input.kind !== "pqc-signature") {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", "The object is not a PQC signature");
    }
    if (!isSignatureAlgorithm(input.algorithm)) {
        throw new PqcError("PQC_UNKNOWN_ALGORITHM", `Unknown signature algorithm "${String(input.algorithm)}"`, {
            details: {supported: PQC_SIGNATURE_ALGORITHMS},
        });
    }
    if (typeof input.keyId !== "string" || !input.keyId.length) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", 'Signature field "keyId" must be a non-empty string');
    }
    if (!Number.isInteger(input.keyVersion) || input.keyVersion < 1) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", 'Signature field "keyVersion" must be a positive integer');
    }
    if (!isBase64Url(input.signature)) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", 'Signature field "signature" must be base64url');
    }
    const algorithm = input.algorithm as PqcSignatureAlgorithm;
    const expected = PQC_ALGORITHM_META[algorithm].signatureBytes;
    let signature: Uint8Array;
    try {
        signature = decodeBase64Url(input.signature);
    } catch (error) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", "The signature is not valid base64url", {cause: error});
    }
    if (expected !== undefined && signature.length !== expected) {
        throw new PqcError("PQC_SIGNATURE_MALFORMED", `Signature for "${algorithm}" must be ${expected} bytes`, {
            details: {algorithm, length: signature.length, expected},
        });
    }
    return {
        v: PQC_SIGNATURE_VERSION,
        kind: "pqc-signature",
        algorithm,
        keyId: input.keyId,
        keyVersion: input.keyVersion,
        signature: input.signature,
        createdAt: typeof input.createdAt === "string" ? input.createdAt : new Date().toISOString(),
    };
}

/**
 * Domain-separated message. The algorithm, key id, key version and a stable
 * prefix are signed, so a signature cannot be replayed in another context.
 */
export function signatureMessage(
    algorithm: PqcSignatureAlgorithm,
    keyId: string,
    keyVersion: number,
    value: string | Uint8Array,
): Uint8Array {
    const prefix = `${PQC_SIGNATURE_DOMAIN}\0${algorithm}\0${keyId}\0${keyVersion}\0signature\0`;
    const message = asBytes(value);
    const output = new Uint8Array(utf8(prefix).length + message.length);
    output.set(utf8(prefix), 0);
    output.set(message, utf8(prefix).length);
    return output;
}

export function signatureFormat(value: unknown): boolean {
    let input: any = value;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return false;
        }
    }
    return Boolean(input && typeof input === "object" && input.kind === "pqc-signature" && input.v === 1);
}
