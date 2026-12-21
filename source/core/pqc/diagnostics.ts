import type { PqcDiagnostic } from "../../types/pqc.ts";

export interface PqcDiagnosticInput {
    enabled: boolean;
    provider?: string;
    providerReady?: boolean;
    providerError?: { code?: string; message?: string };
    keys?: number;
    hasDefaultKeyId?: boolean;
    enforceHybrid?: boolean;
    allowLegacyDecrypt?: boolean;
}

/** Human-actionable, non-sensitive diagnostics used by `pqc doctor` and health. */
export function buildPqcDiagnostics(input: PqcDiagnosticInput): PqcDiagnostic[] {
    const diagnostics: PqcDiagnostic[] = [];

    if (!input.enabled) {
        diagnostics.push({
            code: "PQC_DISABLED",
            severity: "info",
            message: "PQC is disabled; no provider is loaded and no key is looked up",
            action: "Set pqc.enabled: true in raiton.config.ts to enable it",
        });
        return diagnostics;
    }

    if (input.providerError) {
        diagnostics.push({
            code: input.providerError.code || "PQC_PROVIDER_UNAVAILABLE",
            severity: "error",
            message: input.providerError.message || "The PQC provider is not operational",
            action: "Install the optional dependency or fix pqc.provider, then restart",
        });
    } else if (input.providerReady === false) {
        diagnostics.push({
            code: "PQC_PROVIDER_UNAVAILABLE",
            severity: "error",
            message: `PQC provider "${input.provider ?? "unknown"}" is not ready`,
            action: "Run `raiton pqc doctor --json` and fix the reported capability",
        });
    }

    if ((input.keys ?? 0) === 0) {
        diagnostics.push({
            code: "PQC_NO_KEY",
            severity: input.hasDefaultKeyId ? "info" : "warning",
            message: "No PQC key exists yet",
            action: input.hasDefaultKeyId
                ? "The default key will be created lazily on first use"
                : "Call generateKeyPair() or configure pqc.defaultKeyId",
        });
    }

    if (input.enforceHybrid) {
        diagnostics.push({
            code: "PQC_HYBRID_ENFORCED",
            severity: "info",
            message: "Pure ML-KEM envelopes and legacy envelopes are refused",
            action: "Use the hybrid scheme, or disable enforceHybrid to read historical envelopes",
        });
    }

    if (!input.allowLegacyDecrypt) {
        diagnostics.push({
            code: "PQC_LEGACY_DISABLED",
            severity: "info",
            message: "Legacy Vault AES-GCM envelopes are not readable",
            action: "Set pqc.allowLegacyDecrypt: true during a migration window",
        });
    }

    return diagnostics;
}
