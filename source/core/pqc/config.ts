import type { PqcConfig, ResolvedPqcConfig } from "../../types/pqc.ts";
import {
    PQC_DEFAULT_PAYLOAD_BYTES,
    PQC_DEFAULT_SCHEME,
    PQC_DEFAULT_SIGNATURE,
    PQC_SCHEME_IDS,
    PQC_SIGNATURE_ALGORITHMS,
    isPqcScheme,
    isSignatureAlgorithm,
} from "./constants.ts";
import { PqcError } from "./errors.ts";

export function resolvePqcConfig(input: PqcConfig | undefined): ResolvedPqcConfig {
    const config = input ?? {};
    const defaultScheme = config.defaultScheme ?? PQC_DEFAULT_SCHEME;
    if (!isPqcScheme(defaultScheme)) {
        throw new PqcError("PQC_CONFIG_INVALID", `Unknown PQC scheme "${String(defaultScheme)}"`, {
            details: { field: "pqc.defaultScheme", supported: PQC_SCHEME_IDS },
        });
    }
    const defaultSignature = config.defaultSignature ?? PQC_DEFAULT_SIGNATURE;
    if (!isSignatureAlgorithm(defaultSignature)) {
        throw new PqcError("PQC_CONFIG_INVALID", `Unknown PQC signature algorithm "${String(defaultSignature)}"`, {
            details: { field: "pqc.defaultSignature", supported: PQC_SIGNATURE_ALGORITHMS },
        });
    }
    const maxPayloadBytes = config.maxPayloadBytes ?? PQC_DEFAULT_PAYLOAD_BYTES;
    if (!Number.isInteger(maxPayloadBytes) || maxPayloadBytes < 1) {
        throw new PqcError("PQC_CONFIG_INVALID", "pqc.maxPayloadBytes must be a positive integer", {
            details: { field: "pqc.maxPayloadBytes", received: maxPayloadBytes },
        });
    }
    if (config.defaultKeyId !== undefined && (typeof config.defaultKeyId !== "string" || !config.defaultKeyId.trim())) {
        throw new PqcError("PQC_CONFIG_INVALID", "pqc.defaultKeyId must be a non-empty string", {
            details: { field: "pqc.defaultKeyId" },
        });
    }
    return {
        enabled: config.enabled ?? false,
        provider: config.provider?.trim() || "auto",
        defaultScheme,
        defaultSignature,
        enforceHybrid: config.enforceHybrid ?? false,
        allowLegacyDecrypt: config.allowLegacyDecrypt ?? false,
        ...(config.defaultKeyId?.trim() ? { defaultKeyId: config.defaultKeyId.trim() } : {}),
        maxPayloadBytes,
    };
}

export const PQC_DEFAULT_CONFIG: ResolvedPqcConfig = resolvePqcConfig({});
