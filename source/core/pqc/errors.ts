/**
 * Stable, documented PQC error codes.
 *
 * Messages never include plaintext, secret keys, shared secrets, DEKs or raw
 * AAD. `details` only carries non-sensitive metadata (algorithm names, ids,
 * versions, codes).
 */
export type PqcErrorCode =
    | "PQC_DISABLED"
    | "PQC_CONFIG_INVALID"
    | "PQC_PROVIDER_UNAVAILABLE"
    | "PQC_DEPENDENCY_MISSING"
    | "PQC_UNKNOWN_ALGORITHM"
    | "PQC_UNKNOWN_SCHEME"
    | "PQC_ALGORITHM_UNAVAILABLE"
    | "PQC_ENVELOPE_INVALID"
    | "PQC_ENVELOPE_VERSION_UNSUPPORTED"
    | "PQC_SIGNATURE_MALFORMED"
    | "PQC_SIGNATURE_INVALID"
    | "PQC_KEY_NOT_FOUND"
    | "PQC_KEY_REVOKED"
    | "PQC_KEY_DESTROYED"
    | "PQC_KEY_USAGE_MISMATCH"
    | "PQC_KEY_ALGORITHM_MISMATCH"
    | "PQC_KEY_PUBLIC_MISSING"
    | "PQC_PUBLIC_KEY_INVALID"
    | "PQC_DECRYPT_FAILED"
    | "PQC_AAD_MISMATCH"
    | "PQC_LEGACY_DISABLED"
    | "PQC_PAYLOAD_TOO_LARGE"
    | "PQC_SERIALIZATION_FAILED"
    | "PQC_CONTRACT_VALIDATION_FAILED"
    | "PQC_HYBRID_ENFORCED"
    | "PQC_MIGRATION_FAILED"
    | "PQC_RNG_FAILED"
    | "PQC_ABORTED"
    | "PQC_OPERATION_FAILED";

export interface PqcErrorOptions {
    cause?: unknown;
    details?: Record<string, unknown>;
}

export class PqcError extends Error {
    public readonly name = "PqcError";

    constructor(
        public readonly code: PqcErrorCode,
        message: string,
        options: PqcErrorOptions = {},
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
        if (options.cause !== undefined) (this as any).cause = options.cause;
        if (options.details) this.details = options.details;
    }

    public readonly details?: Record<string, unknown>;
}

export function isPqcError(error: unknown): error is PqcError {
    return (
        error instanceof PqcError ||
        (typeof error === "object" &&
            error !== null &&
            (error as any).name === "PqcError" &&
            typeof (error as any).code === "string" &&
            String((error as any).code).startsWith("PQC_"))
    );
}

export function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
        throw new PqcError("PQC_ABORTED", "The PQC operation was aborted");
    }
}

export function asPqcError(error: unknown, fallback: PqcErrorCode = "PQC_OPERATION_FAILED"): PqcError {
    if (isPqcError(error)) return error;
    const message = error instanceof Error ? error.message : String(error);
    return new PqcError(fallback, message, { cause: error });
}

/** Remove any accidental secret from an error before it reaches a log. */
export function redactError(error: unknown): { name: string; code?: string; message: string } {
    if (isPqcError(error)) return { name: "PqcError", code: error.code, message: error.message };
    if (error instanceof Error) return { name: error.name, message: error.message };
    return { name: "Error", message: String(error) };
}
