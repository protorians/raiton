export class AiError extends Error {
    public readonly name = "AiError";

    constructor(
        public readonly code: "AI_PROVIDER_NOT_FOUND" | "AI_PROVIDER_INVALID" | "AI_REQUEST_FAILED",
        message: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
