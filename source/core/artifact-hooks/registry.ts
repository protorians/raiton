import { Logger } from "@protorians/logger";
import type {
    ArtifactHookDefinition,
    ArtifactHookManifestEntry,
    ArtifactHookPhase,
    ArtifactOrigin,
    ExceptionPolicy,
    HookDiagnostic,
    HookForMetadata,
} from "../../types/index.ts";
import { Injection } from "../injection/injection.ts";
import { ArtifactHookChain } from "./chain.ts";
import { hookDiagnostic } from "./diagnostics.ts";
import { classifyMethod, getHookForMetadata, getHookableMetadata, isHookableConstruct } from "./metadata.ts";
import { normalizeExceptionPolicy, resolveExceptionPolicy } from "./policy.ts";
import { applyArtifactHookWrappers, installInstanceHook, unwrapTarget } from "./wrapper.ts";

function normalizePriority(
    value: unknown,
    diagnostics: HookDiagnostic[],
    context: {
        hook: string;
        target: string;
        method?: string;
        phase?: string;
        origin: ArtifactOrigin;
    },
): number {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (value !== undefined) {
        diagnostics.push(
            hookDiagnostic("HOOK_PRIORITY_INVALID", {
                message: `Invalid priority "${String(value)}" on ${context.hook}`,
                target: context.target,
                ...(context.method ? { method: context.method } : {}),
                ...(context.phase ? { phase: context.phase } : {}),
                origin: context.origin,
            }),
        );
    }
    return 0;
}

export interface MountHookOptions {
    origin?: ArtifactOrigin;
    file?: string;
    package?: string;
    module?: string;
}

/**
 * Per-application artifact hook registry.
 *
 * Controllers and injectable services share the same definitions, but only
 * services are patched on their prototype: controllers invoke the chain at the
 * unique route call site to avoid a second call path.
 */
export class ArtifactHookRegistry {
    private definitions: ArtifactHookDefinition[] = [];
    private diagnostics: HookDiagnostic[] = [];
    private chains = new Map<object, Map<string, ArtifactHookChain>>();
    private targetsSet = new Set<object>();
    private sequence = 0;
    private instanceHook?: (instance: any, construct: Function) => void;
    private installed = false;

    constructor(public readonly application?: unknown) {}

    list(): ArtifactHookDefinition[] {
        return [...this.definitions].sort((left, right) => {
            const target = left.targetName.localeCompare(right.targetName);
            if (target) return target;
            const method = left.method.localeCompare(right.method);
            if (method) return method;
            const phase = left.phase.localeCompare(right.phase);
            if (phase) return phase;
            return left.priority - right.priority || left.order - right.order;
        });
    }

    manifest(): ArtifactHookManifestEntry[] {
        return this.list().map((definition) => ({
            hook: definition.hookName,
            target: definition.targetName,
            method: definition.method,
            phase: definition.phase,
            priority: definition.priority,
            exceptionPolicy: definition.exceptionPolicy,
            origin: definition.origin,
            ...(definition.file ? { file: definition.file } : {}),
            ...(definition.package ? { package: definition.package } : {}),
            ...(definition.module ? { module: definition.module } : {}),
        }));
    }

    diagnosticsList(): HookDiagnostic[] {
        return [...this.diagnostics];
    }

    clear(): void {
        if (this.instanceHook) {
            Injection.offInstance(this.instanceHook);
            this.instanceHook = undefined;
        }
        for (const target of this.targetsSet) unwrapTarget(target);
        this.definitions = [];
        this.diagnostics = [];
        this.chains.clear();
        this.targetsSet.clear();
        this.sequence = 0;
        this.installed = false;
    }

    hasTarget(target: unknown): boolean {
        return Boolean(target && this.targetsSet.has(target as object));
    }

    targets(): object[] {
        return [...this.targetsSet];
    }

    methodsFor(targetClass: any): string[] {
        const output = new Set<string>();
        for (const definition of this.definitions) {
            if (definition.targetClass === targetClass) output.add(definition.method);
        }
        return [...output];
    }

    chainFor(targetClass: any, method: string): ArtifactHookChain | undefined {
        if (!targetClass || !this.targetsSet.has(targetClass)) return undefined;
        let byMethod = this.chains.get(targetClass);
        if (!byMethod) {
            byMethod = new Map();
            this.chains.set(targetClass, byMethod);
        }
        let chain = byMethod.get(method);
        if (!chain) {
            chain = new ArtifactHookChain(targetClass.name ?? "Target", method);
            byMethod.set(method, chain);
        }
        const definitions = this.definitions.filter(
            (definition) => definition.targetClass === targetClass && definition.method === method,
        );
        chain.update(definitions);
        return chain.hasHooks ? chain : undefined;
    }

    /**
     * Register every hook declared by a `@HookFor` class. Invalid declarations
     * produce a stable diagnostic and are skipped; they never crash startup.
     */
    mountHookClass(construct: any, options: MountHookOptions = {}): boolean {
        const metadata: HookForMetadata | undefined = getHookForMetadata(construct);
        if (!metadata) return false;

        const origin = options.origin ?? "scan";
        const hookName = metadata.name || construct?.name || "ArtifactHook";
        const targetClass: any = metadata.target;
        const targetName = metadata.targetName || targetClass?.name || "UnknownTarget";

        // Hook classes are never hookable themselves: this prevents recursive
        // hook-on-hook execution regardless of user declarations.
        if (targetClass && getHookForMetadata(targetClass)) {
            this.diagnostics.push(
                hookDiagnostic("HOOK_METHOD_UNSUPPORTED", {
                    message: `@HookFor(${targetName}) targets another hook class; hook classes cannot be hooked`,
                    target: targetName,
                    origin,
                    ...(options.file ? { location: options.file } : {}),
                }),
            );
            return false;
        }

        if (!targetClass || !isHookableConstruct(targetClass)) {
            this.diagnostics.push(
                hookDiagnostic("HOOK_TARGET_NOT_HOOKABLE", {
                    message: `@HookFor(${targetName}) cannot be mounted because ${targetName} is not decorated with @Hookable()`,
                    target: targetName,
                    origin,
                    ...(options.file ? { location: options.file } : {}),
                }),
            );
            Logger.warn(`[hook] ${hookName} skipped: target ${targetName} is not @Hookable()`);
            return false;
        }

        const targetMetadata = getHookableMetadata(targetClass)!;
        const methods = targetMetadata.methods ?? {};
        const include = new Set(targetMetadata.include ?? []);
        const exclude = new Set(targetMetadata.exclude ?? []);

        let mounted = 0;
        for (const declaration of metadata.hooks) {
            const method = declaration.method;
            if (include.size && !include.has(method)) continue;
            if (exclude.has(method)) continue;

            const support = classifyMethod(targetClass, method);
            if (!support.supported) {
                const reason = support.reason ?? "unknown";
                const code = reason === "unknown" ? "HOOK_METHOD_UNKNOWN" : "HOOK_METHOD_UNSUPPORTED";
                this.diagnostics.push(
                    hookDiagnostic(code, {
                        message:
                            code === "HOOK_METHOD_UNKNOWN"
                                ? `@HookFor(${targetName}) targets unknown method "${method}"`
                                : `@HookFor(${targetName}) targets unsupported ${reason} method "${method}"`,
                        target: targetName,
                        method,
                        phase: declaration.phase,
                        origin,
                        ...(options.file ? { location: options.file } : {}),
                    }),
                );
                Logger.warn(`[hook] ${hookName} skipped ${method}: ${code}`);
                continue;
            }

            if (support.inherited && targetMetadata.inherited !== true) {
                this.diagnostics.push(
                    hookDiagnostic("HOOK_METHOD_UNSUPPORTED", {
                        message: `@HookFor(${targetName}) targets inherited method "${method}" but @Hookable({ inherited: false })`,
                        target: targetName,
                        method,
                        phase: declaration.phase,
                        origin,
                        ...(options.file ? { location: options.file } : {}),
                    }),
                );
                continue;
            }

            const phasePolicy = normalizeExceptionPolicy(declaration.exceptionPolicy);
            const hookPolicy = normalizeExceptionPolicy(metadata.exceptionPolicy);
            const methodPolicy = normalizeExceptionPolicy(methods[method]?.exceptionPolicy);
            const targetPolicy = normalizeExceptionPolicy(targetMetadata.exceptionPolicy);
            const exceptionPolicy: ExceptionPolicy = resolveExceptionPolicy({
                ...(phasePolicy ? { phase: phasePolicy } : {}),
                ...(hookPolicy ? { hook: hookPolicy } : {}),
                ...(methodPolicy ? { targetMethod: methodPolicy } : {}),
                ...(targetPolicy ? { target: targetPolicy } : {}),
            });

            const priority =
                declaration.priority ?? metadata.priority ?? methods[method]?.priority ?? targetMetadata.priority ?? 0;
            const normalizedPriority = normalizePriority(priority, this.diagnostics, {
                hook: hookName,
                target: targetName,
                method,
                phase: declaration.phase,
                origin,
            });

            const existing = this.definitions.find(
                (definition) =>
                    definition.hookName === hookName &&
                    definition.targetName === targetName &&
                    definition.method === method &&
                    definition.phase === declaration.phase,
            );

            const definition: ArtifactHookDefinition = {
                hookClass: construct,
                hookName,
                targetClass,
                targetName,
                method,
                phase: declaration.phase,
                priority: normalizedPriority,
                exceptionPolicy,
                propertyKey: declaration.propertyKey,
                origin,
                order: existing?.order ?? this.sequence++,
                ...(options.file ? { file: options.file } : {}),
                ...(options.package ? { package: options.package } : {}),
                ...(options.module ? { module: options.module } : {}),
            };

            if (existing) {
                const index = this.definitions.indexOf(existing);
                this.definitions[index] = definition;
            } else {
                this.definitions.push(definition);
            }
            this.targetsSet.add(targetClass);
            mounted += 1;
        }

        if (mounted) {
            this.recompileTarget(targetClass);
        }
        return mounted > 0;
    }

    /**
     * Rebind definitions to a fresh class object after HMR recompiled the
     * target. The hook declarations are keyed by target name, so the new class
     * receives the same hooks without manual registration.
     */
    rebindTargetName(targetName: string, targetClass: any): void {
        if (!targetName || !targetClass) return;
        const affected = new Set<object>();
        for (const definition of this.definitions) {
            if (definition.targetName !== targetName) continue;
            affected.add(definition.targetClass as object);
            definition.targetClass = targetClass;
        }
        if (!affected.size) return;
        for (const previous of affected) {
            this.targetsSet.delete(previous);
            this.chains.delete(previous);
            unwrapTarget(previous);
        }
        this.targetsSet.add(targetClass);
        this.recompileTarget(targetClass);
        this.apply();
    }

    /** Remove all hooks declared by one hook class (HMR replacement/unmount). */
    removeByHookName(hookName: string): void {
        const affected = new Set<object>();
        this.definitions = this.definitions.filter((definition) => {
            if (definition.hookName !== hookName) return true;
            affected.add(definition.targetClass as object);
            return false;
        });
        for (const target of affected) this.recompileTarget(target);
    }

    /** Remove all hooks discovered in a file that disappeared. */
    removeByFile(filename: string): void {
        const affected = new Set<object>();
        this.definitions = this.definitions.filter((definition) => {
            if (definition.file !== filename) return true;
            affected.add(definition.targetClass as object);
            return false;
        });
        for (const target of affected) this.recompileTarget(target);
    }

    /**
     * Recompile chains for one target in place. Existing chain objects are
     * mutated, so a controller handler compiled before the reload immediately
     * sees the new hook list without re-registering anything.
     */
    recompileTarget(targetClass: any): void {
        if (!targetClass) return;
        const byMethod = this.chains.get(targetClass);
        if (byMethod) {
            for (const [method, chain] of byMethod) {
                chain.update(
                    this.definitions.filter(
                        (definition) => definition.targetClass === targetClass && definition.method === method,
                    ),
                );
            }
        }
        const methods = this.methodsFor(targetClass);
        if (!methods.length) {
            this.targetsSet.delete(targetClass);
            unwrapTarget(targetClass);
            return;
        }
        this.targetsSet.add(targetClass);
        for (const method of methods) {
            if (!this.chains.has(targetClass)) this.chains.set(targetClass, new Map());
            if (!this.chains.get(targetClass)!.has(method)) {
                const chain = new ArtifactHookChain(targetClass.name ?? "Target", method);
                chain.update(
                    this.definitions.filter(
                        (definition) => definition.targetClass === targetClass && definition.method === method,
                    ),
                );
                this.chains.get(targetClass)!.set(method, chain);
            }
        }
    }

    /** Compile chains and install injectable wrappers after discovery. */
    apply(): this {
        if (!this.installed) {
            this.instanceHook = installInstanceHook(this);
            Injection.onInstance(this.instanceHook);
            this.installed = true;
        }
        for (const target of [...this.targetsSet]) this.recompileTarget(target);
        applyArtifactHookWrappers(this);
        return this;
    }
}
