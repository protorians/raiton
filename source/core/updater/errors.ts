/** Error raised by update/release helpers. `code` is stable for CLI/JSON use. */
export class UpdateError extends Error {
    public readonly code: string;
    public readonly hint?: string;

    constructor(message: string, options: { code?: string; hint?: string } = {}) {
        super(message);
        this.name = "UpdateError";
        this.code = options.code ?? "UPDATE_FAILED";
        this.hint = options.hint;
    }
}
