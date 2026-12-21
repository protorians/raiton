import { ERROR_CATALOG, errorDocsUrl } from "../../framework/errors/catalog.ts";
import { HttpStatus } from "../../framework/enums/http-status.enum.ts";
import type { ArtifactOrigin, HookDiagnostic, HookDiagnosticSeverity } from "../../types/index.ts";

export const HOOK_DOCS_PATH = "user-guide/hooks.md";

export interface HookDiagnosticDefinition {
    severity: HookDiagnosticSeverity;
    message: string;
    action: string;
}

/**
 * Stable artifact-hook diagnostic codes. Codes are additive and never renamed
 * so CLI output, tests and documentation links stay valid across releases.
 */
export const HOOK_DIAGNOSTICS: Record<string, HookDiagnosticDefinition> = {
    HOOK_TARGET_NOT_HOOKABLE: {
        severity: "error",
        message: "An artifact hook targets a class that is not @Hookable",
        action: "Decorate the target class with @Hookable() or remove the @HookFor() hook.",
    },
    HOOK_TARGET_NOT_MOUNTED: {
        severity: "warning",
        message: "An artifact hook targets a class that is not mounted",
        action: "Declare the target in the scan or in artifacts.bridge.ts.",
    },
    HOOK_METHOD_UNKNOWN: {
        severity: "error",
        message: "An artifact hook targets a method that does not exist",
        action: "Fix the method name in @Before/@After/@Around/@OnError or in @Hookable({ methods }).",
    },
    HOOK_METHOD_UNSUPPORTED: {
        severity: "error",
        message: "An artifact hook targets a method kind that cannot be hooked",
        action: "Only instance methods can be hooked; static methods, getters, setters, generators and private methods are excluded.",
    },
    HOOK_DUPLICATE: {
        severity: "warning",
        message: "The same artifact hook is declared more than once",
        action: "Remove the duplicate declaration; the latest declaration replaces the previous one atomically.",
    },
    HOOK_PRIORITY_INVALID: {
        severity: "warning",
        message: "An artifact hook priority is not a finite number",
        action: "Use a numeric priority such as 0, 10 or -10.",
    },
    HOOK_AROUND_INVALID: {
        severity: "error",
        message: "An @Around hook did not call next exactly once",
        action: "Call the `next` callback exactly once, or throw an exception to interrupt the call.",
    },
    HOOK_HOOKABLE_METHOD_INVALID: {
        severity: "warning",
        message: "A method declared in @Hookable include/exclude is not supported",
        action: "Remove the method from the include/exclude list or expose a regular instance method.",
    },
};

for (const [code, definition] of Object.entries(HOOK_DIAGNOSTICS)) {
    if (ERROR_CATALOG[code]) continue;
    ERROR_CATALOG[code] = {
        code,
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: definition.message,
        docsPath: HOOK_DOCS_PATH,
        hint: definition.action,
    };
}

export interface HookDiagnosticOptions {
    message?: string;
    action?: string;
    target?: string;
    method?: string;
    phase?: string;
    origin?: ArtifactOrigin;
    location?: string;
    severity?: HookDiagnosticSeverity;
}

export function hookDiagnostic(code: string, options: HookDiagnosticOptions = {}): HookDiagnostic {
    const definition = HOOK_DIAGNOSTICS[code] ?? HOOK_DIAGNOSTICS.HOOK_METHOD_UNKNOWN;
    return {
        code,
        severity: options.severity ?? definition.severity,
        message: options.message ?? definition.message,
        action: options.action ?? definition.action,
        docsUrl: errorDocsUrl(HOOK_DOCS_PATH),
        ...(options.target ? { target: options.target } : {}),
        ...(options.method ? { method: options.method } : {}),
        ...(options.phase ? { phase: options.phase } : {}),
        ...(options.origin ? { origin: options.origin } : {}),
        ...(options.location ? { location: options.location } : {}),
    };
}

/** Error thrown when an @Around hook violates its contract. */
export class ArtifactHookError extends Error {
    public readonly code: string;
    public readonly diagnostic: HookDiagnostic;

    constructor(code: string, options: HookDiagnosticOptions = {}) {
        const diagnostic = hookDiagnostic(code, options);
        super(diagnostic.message);
        this.name = "ArtifactHookError";
        this.code = code;
        this.diagnostic = diagnostic;
    }

    toJSON() {
        return {
            code: this.code,
            message: this.message,
            action: this.diagnostic.action,
            docsUrl: this.diagnostic.docsUrl,
            ...(this.diagnostic.target ? { target: this.diagnostic.target } : {}),
            ...(this.diagnostic.method ? { method: this.diagnostic.method } : {}),
            ...(this.diagnostic.phase ? { phase: this.diagnostic.phase } : {}),
        };
    }
}
