import type { PqcInspection } from "../../types/pqc.ts";
import { PQC_ENVELOPE_VERSION, PQC_SIGNATURE_VERSION } from "./constants.ts";

function parse(value: unknown): any {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return undefined;
        }
    }
    return value;
}

/**
 * Format detection without decryption and without touching a key.
 *
 * Unknown versions and malformed objects are still reported so a caller can
 * distinguish "legacy", "PQC" and "unsupported".
 */
export function inspectPqcValue(value: unknown): PqcInspection {
    const input = parse(value);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return { format: "unknown", reason: "not-an-object" };
    }

    if (input.kind === "pqc-envelope") {
        return {
            format: "pqc-envelope",
            version: typeof input.v === "number" ? input.v : undefined,
            scheme: typeof input.scheme === "string" ? input.scheme : undefined,
            kem: typeof input.kem === "string" ? input.kem : undefined,
            dem: typeof input.dem === "string" ? input.dem : undefined,
            keyId: typeof input.keyId === "string" ? input.keyId : undefined,
            keyVersion: Number.isInteger(input.keyVersion) ? input.keyVersion : undefined,
            createdAt: typeof input.createdAt === "string" ? input.createdAt : undefined,
            ...(input.v !== PQC_ENVELOPE_VERSION ? { reason: "unsupported-version" } : {}),
        };
    }

    if (input.kind === "pqc-signature") {
        return {
            format: "pqc-signature",
            version: typeof input.v === "number" ? input.v : undefined,
            algorithm: typeof input.algorithm === "string" ? input.algorithm : undefined,
            keyId: typeof input.keyId === "string" ? input.keyId : undefined,
            keyVersion: Number.isInteger(input.keyVersion) ? input.keyVersion : undefined,
            createdAt: typeof input.createdAt === "string" ? input.createdAt : undefined,
            ...(input.v !== PQC_SIGNATURE_VERSION ? { reason: "unsupported-version" } : {}),
        };
    }

    if (
        input.v === 1 &&
        input.algorithm === "aes-256-gcm" &&
        typeof input.ciphertext === "string" &&
        typeof input.iv === "string" &&
        typeof input.tag === "string"
    ) {
        return {
            format: "vault-aes-256-gcm",
            version: 1,
            algorithm: "aes-256-gcm",
            keyId: typeof input.keyId === "string" ? input.keyId : undefined,
            keyVersion: Number.isInteger(input.keyVersion) ? input.keyVersion : undefined,
            createdAt: typeof input.createdAt === "string" ? input.createdAt : undefined,
        };
    }

    return { format: "unknown", reason: "unrecognized-format" };
}
