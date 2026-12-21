import { PqcError } from "./errors.ts";

function canonicalValue(value: unknown, seen: WeakSet<object>): unknown {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new PqcError("PQC_SERIALIZATION_FAILED", "AAD context contains NaN or Infinity");
        }
        return value;
    }
    if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
        throw new PqcError("PQC_SERIALIZATION_FAILED", "AAD context contains a non-JSON value");
    }
    if (Array.isArray(value)) {
        return value.map((item) => canonicalValue(item, seen));
    }
    if (typeof value === "object") {
        if (seen.has(value)) {
            throw new PqcError("PQC_SERIALIZATION_FAILED", "AAD context contains a circular reference");
        }
        seen.add(value);
        const output: Record<string, unknown> = {};
        for (const key of Object.keys(value as Record<string, unknown>).sort()) {
            const item = (value as Record<string, unknown>)[key];
            if (item === undefined) continue;
            output[key] = canonicalValue(item, seen);
        }
        seen.delete(value);
        return output;
    }
    return value;
}

/**
 * Deterministic AAD builder for application context objects.
 *
 * Object keys are sorted recursively; array order is preserved. The output is
 * stable across processes and runtimes, so the receiver can rebuild the exact
 * same AAD at decryption time.
 */
export function canonicalAad(context: string | Record<string, unknown> | null | undefined): string {
    if (context === null || context === undefined) return "";
    if (typeof context === "string") return context;
    return JSON.stringify(canonicalValue(context, new WeakSet()));
}
