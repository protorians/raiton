import type {ContextInterface, HookHandlerCallable, HookNameType} from "./core.ts";
import type {ArtifactOrigin} from "./bridge.ts";

/** Lifecycle phases executed by the HTTP runtime. */
export type LifecycleHookName = HookNameType;

/** Execution phase of an artifact hook. */
export type ArtifactHookPhase = "before" | "after" | "around" | "error";

/** Human-readable decorator name for an artifact hook phase. */
export type ArtifactHookDecoratorName = "Before" | "After" | "Around" | "OnError";

/**
 * What happens when an artifact hook throws an `HttpException` or a
 * `ThrowableResponse`.
 *
 * `propagate` interrupts the call; `ignore` logs the exception and continues.
 * The default is `propagate` and non-HTTP errors are always propagated.
 */
export type ExceptionPolicy = "propagate" | "ignore";

export interface ArtifactHookPhaseOptions {
    /** Lower runs first. Defaults to `0`. */
    priority?: number;
    /** Overrides the hook class, target method and target class policy. */
    exceptionPolicy?: ExceptionPolicy;
}

export interface ArtifactHookMethodOptions {
    priority?: number;
    exceptionPolicy?: ExceptionPolicy;
}

export interface HookableOptions {
    /** Only these methods are eligible. Defaults to every supported method. */
    include?: string[];
    /** Methods excluded from hook installation. */
    exclude?: string[];
    /** Default priority for hooks targeting the class. Defaults to `0`. */
    priority?: number;
    /** Hook inherited methods too. Defaults to `false`. */
    inherited?: boolean;
    /** Default exception policy for the target class. */
    exceptionPolicy?: ExceptionPolicy;
    /** Per-method priority and exception policy. */
    methods?: Record<string, ArtifactHookMethodOptions>;
}

export interface HookForOptions {
    /** Default priority for every phase of the hook class. Defaults to `0`. */
    priority?: number;
    /** Default exception policy for the hook class. */
    exceptionPolicy?: ExceptionPolicy;
}

export interface HookableMetadata extends HookableOptions {
    name: string;
    construct: Function;
}

export interface ArtifactHookMethodMetadata extends ArtifactHookPhaseOptions {
    phase: ArtifactHookPhase;
    method: string;
    /** Method name on the hook class that implements the phase. */
    propertyKey: string;
    order: number;
}

export interface HookForMetadata extends HookForOptions {
    name: string;
    target: Function;
    targetName: string;
    hooks: ArtifactHookMethodMetadata[];
}

/**
 * Context received by every artifact hook. The framework never exposes a
 * mutator: hooks are observers and their return values are ignored.
 */
export interface ArtifactHookContext<
    TTarget = unknown,
    TMethod extends keyof TTarget = keyof TTarget,
> {
    readonly target: TTarget;
    readonly instance: TTarget;
    readonly method: TMethod & string;
    readonly phase: ArtifactHookPhase;
    readonly args: TTarget[TMethod] extends (...args: infer A) => any ? A : never;
    readonly result?: unknown;
    readonly error?: unknown;
    /** Current HTTP request, or `undefined` outside an HTTP request. */
    readonly request?: ContextInterface;
    /** Optional cancellation signal owned by the surrounding task. */
    readonly signal?: AbortSignal;
}

export type ArtifactHookHandler = (context: any, ...extra: any[]) => any;

/** A fully resolved artifact hook definition held by the registry. */
export interface ArtifactHookDefinition {
    hookClass: unknown;
    hookName: string;
    targetClass: unknown;
    targetName: string;
    method: string;
    phase: ArtifactHookPhase;
    priority: number;
    exceptionPolicy: ExceptionPolicy;
    /** Method on the hook class implementing the phase. */
    propertyKey: string;
    origin: ArtifactOrigin;
    order: number;
    file?: string;
    package?: string;
    module?: string;
}

export type HookDiagnosticSeverity = "error" | "warning" | "info";

export interface HookDiagnostic {
    code: string;
    severity: HookDiagnosticSeverity;
    message: string;
    action: string;
    docsUrl: string;
    target?: string;
    method?: string;
    phase?: string;
    origin?: ArtifactOrigin;
    location?: string;
}

export interface LifecycleHookManifestEntry {
    phase: LifecycleHookName;
    priority: number;
    order: number;
    origin?: ArtifactOrigin;
    name?: string;
}

export interface ArtifactHookManifestEntry {
    hook: string;
    target: string;
    method: string;
    phase: ArtifactHookPhase;
    priority: number;
    exceptionPolicy: ExceptionPolicy;
    origin: ArtifactOrigin;
    file?: string;
    package?: string;
    module?: string;
}

export interface HooksManifest {
    lifecycle: LifecycleHookManifestEntry[];
    artifacts: ArtifactHookManifestEntry[];
    diagnostics: HookDiagnostic[];
    capabilities: {
        lifecycle: LifecycleHookName[];
        artifactPhases: ArtifactHookPhase[];
        asyncLocalStorage: boolean;
    };
}

/** Options accepted by `HookStore.add()` and `scope.addHook()`. */
export interface LifecycleHookOptions {
    priority?: number;
    name?: string;
    origin?: ArtifactOrigin;
}

export interface LifecycleHookRegistration {
    handler: HookHandlerCallable;
    priority: number;
    order: number;
    name?: string;
    origin?: ArtifactOrigin;
}

/** Diagnostics produced by an artifact hook registry. */
export interface ArtifactHookCapabilities {
    asyncLocalStorage: boolean;
    phases: ArtifactHookPhase[];
}
