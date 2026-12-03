export class KitError extends Error {
    public readonly name = "KitError";

    constructor(
        public readonly code: "KIT_INVALID" | "KIT_DUPLICATE" | "KIT_NOT_FOUND" | "KIT_INSTALL_FAILED",
        message: string,
        public readonly kit?: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
