/**
 * Runtime code-generation guard for `security.disallowCodeGeneration`
 * (spec 012 FR-065). Disabled by default: installing the guard is the only
 * operation that touches globals.
 */

export type CodeGenerationPolicy = boolean | "strict";

export interface CodeGenerationGuardState {
    installed: boolean;
    policy: CodeGenerationPolicy;
    restore(): void;
}

let activeGuard: CodeGenerationGuardState | undefined;

const REMEDIATION =
    "Code generation from strings is disabled by Raiton security.disallowCodeGeneration. " +
    "Remove eval()/new Function() usage or use a static module/import instead. " +
    "Set security.disallowCodeGeneration to false only when you trust every dependency.";

function blocked(): never {
    const error = new EvalError(REMEDIATION);
    (error as any).code = "CODE_GENERATION_DISALLOWED";
    throw error;
}

function guardFunctionConstructor(original: FunctionConstructor): FunctionConstructor {
    const Wrapped = function (this: any, ...args: any[]) {
        void args;
        blocked();
    };
    Object.defineProperty(Wrapped, "name", { value: "Function" });
    Wrapped.prototype = original.prototype;
    return Wrapped as unknown as FunctionConstructor;
}

/**
 * Install the guard. `true` blocks `eval` and `new Function`; `"strict"` also
 * blocks string-based timers and indirect string execution paths where the
 * runtime exposes them.
 */
export function installCodeGenerationGuard(policy: CodeGenerationPolicy = true): CodeGenerationGuardState | undefined {
    if (policy === false) return undefined;
    if (activeGuard?.installed) {
        if (activeGuard.policy === policy || activeGuard.policy === "strict") return activeGuard;
        activeGuard.restore();
    }

    if (typeof globalThis === "undefined") return undefined;
    if (typeof (globalThis as any).eval !== "function") return undefined;

    const global = globalThis as any;
    const originalEval = global.eval;
    const originalFunction = global.Function;
    const originalSetTimeout = global.setTimeout;
    const originalSetInterval = global.setInterval;
    const strict = policy === "strict";

    const guardedEval = function (this: any, code: any) {
        // Any eval call is blocked in both modes.
        void code;
        blocked();
    };
    Object.defineProperty(guardedEval, "name", { value: "eval" });
    global.eval = guardedEval;
    global.Function = guardFunctionConstructor(originalFunction);

    if (strict && typeof originalSetTimeout === "function") {
        global.setTimeout = function (handler: any, ...args: any[]) {
            if (typeof handler === "string") blocked();
            return originalSetTimeout.call(global, handler, ...args);
        };
    }
    if (strict && typeof originalSetInterval === "function") {
        global.setInterval = function (handler: any, ...args: any[]) {
            if (typeof handler === "string") blocked();
            return originalSetInterval.call(global, handler, ...args);
        };
    }

    let restored = false;
    const state: CodeGenerationGuardState = {
        installed: true,
        policy,
        restore() {
            if (restored) return;
            restored = true;
            global.eval = originalEval;
            global.Function = originalFunction;
            if (originalSetTimeout) global.setTimeout = originalSetTimeout;
            if (originalSetInterval) global.setInterval = originalSetInterval;
            if (activeGuard === state) activeGuard = undefined;
        },
    };
    activeGuard = state;
    return state;
}

export function activeCodeGenerationGuard(): CodeGenerationGuardState | undefined {
    return activeGuard;
}

export function resolveCodeGenerationPolicy(
    ...values: Array<CodeGenerationPolicy | undefined>
): CodeGenerationPolicy | false {
    // "strict" is the strongest policy and wins over a plain boolean.
    if (values.some((value) => value === "strict")) return "strict";
    if (values.some((value) => value === true)) return true;
    return false;
}

export function codeGenerationRemediation(): string {
    return REMEDIATION;
}
