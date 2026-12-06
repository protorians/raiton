export type VaultErrorCode =
    | "VAULT_KEY_NOT_FOUND"
    | "VAULT_KEY_REVOKED"
    | "VAULT_KEY_DESTROYED"
    | "VAULT_KEY_USAGE_MISMATCH"
    | "VAULT_DECRYPT_FAILED"
    | "VAULT_INVALID_ENVELOPE"
    | "VAULT_INVALID_KEY_MATERIAL"
    | "VAULT_DISABLED";

export class VaultError extends Error {
    public readonly name = "VaultError";

    constructor(
        public readonly code: VaultErrorCode,
        message: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
