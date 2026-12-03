export type ModuleErrorCode =
    | "MODULE_INVALID"
    | "MODULE_DUPLICATE"
    | "MODULE_NOT_FOUND"
    | "MODULE_DEPENDENCY_MISSING"
    | "MODULE_CAPABILITY_MISSING"
    | "MODULE_INSTALL_FAILED"
    | "MODULE_NOT_INSTALLED";

export class ModuleError extends Error {
    public readonly name = "ModuleError";

    constructor(
        public readonly code: ModuleErrorCode,
        message: string,
        public readonly module?: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
