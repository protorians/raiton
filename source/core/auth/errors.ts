import type { AuthFailureReason } from "../../types/auth.ts";

/**
 * Stable authentication error codes (spec 006 FR-009/FR-010/FR-034).
 *
 * They are additive entries in the public error catalogue and never reveal
 * whether a principal exists.
 */
export const AUTH_ERROR_CODES = {
    UNAUTHENTICATED: "UNAUTHENTICATED",
    FORBIDDEN: "FORBIDDEN",
    SESSION_EXPIRED: "SESSION_EXPIRED",
    STRATEGY_INVALID: "STRATEGY_INVALID",
    AUTH_STORE_UNAVAILABLE: "AUTH_STORE_UNAVAILABLE",
    OAUTH_STATE_INVALID: "OAUTH_STATE_INVALID",
} as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

export class AuthError extends Error {
    constructor(
        public readonly code: AuthErrorCode,
        message: string,
        public readonly statusCode: number,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        this.name = "AuthError";
    }
}

export function reasonFromCode(code: AuthErrorCode): AuthFailureReason {
    switch (code) {
        case AUTH_ERROR_CODES.SESSION_EXPIRED:
            return "expired";
        case AUTH_ERROR_CODES.FORBIDDEN:
            return "insufficient";
        case AUTH_ERROR_CODES.OAUTH_STATE_INVALID:
            return "invalid";
        case AUTH_ERROR_CODES.AUTH_STORE_UNAVAILABLE:
            return "store-unavailable";
        case AUTH_ERROR_CODES.STRATEGY_INVALID:
            return "error";
        default:
            return "invalid";
    }
}

/** Public, non-enumerable description of an authentication failure. */
export function authFailureMessage(reason?: AuthFailureReason): string {
    switch (reason) {
        case "missing":
            return "Authentication required";
        case "expired":
            return "Credentials expired";
        case "malformed":
            return "Malformed credentials";
        case "audience":
        case "issuer":
        case "signature":
            return "Invalid credentials";
        case "store-unavailable":
            return "Authentication is temporarily unavailable";
        case "insufficient":
            return "Insufficient permissions";
        default:
            return "Invalid credentials";
    }
}
