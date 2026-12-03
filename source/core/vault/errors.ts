export class VaultError extends Error {
    public readonly name = "VaultError";

    constructor(
        public readonly code: "VAULT_KEY_NOT_FOUND" | "VAULT_KEY_REVOKED" | "VAULT_DECRYPT_FAILED" | "VAULT_INVALID_ENVELOPE" | "VAULT_DISABLED",
        message: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
