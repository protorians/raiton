import {Injection} from "../injection/injection.ts";
import {Logger} from "@protorians/logger";
import type {
    ArtifactHookDefinition,
    ArtifactHookPhase,
    ContextInterface,
} from "../../types/index.ts";
import {ArtifactHookError} from "./diagnostics.ts";
import {shouldIgnoreException} from "./policy.ts";
import {getDebugCollector} from "../../debug/runtime.ts";
import {metrics} from "../../framework/observability/metrics.ts";

export interface ArtifactHookInvocation {
    targetClass: unknown;
    targetName: string;
    instance: unknown;
    method: string;
    args: any[];
    request?: ContextInterface;
    signal?: AbortSignal;
    invoke: () => any;
}

function byPriorityAscending(left: ArtifactHookDefinition, right: ArtifactHookDefinition): number {
    return left.priority - right.priority || left.order - right.order;
}

function byPriorityDescending(left: ArtifactHookDefinition, right: ArtifactHookDefinition): number {
    return right.priority - left.priority || left.order - right.order;
}

function invokeHook(definition: ArtifactHookDefinition, context: any, extra: any[] = []): any {
    const instance: any = Injection.get(definition.hookName);
    if (!instance || typeof instance[definition.propertyKey] !== "function") {
        throw new ArtifactHookError("HOOK_METHOD_UNKNOWN", {
            target: definition.targetName,
            method: definition.method,
            phase: definition.phase,
        });
    }
    return instance[definition.propertyKey](context, ...extra);
}

/**
 * Compiled, immutable snapshot of every hook declared for one target method.
 *
 * The chain object is reused and updated in place on HMR so a controller
 * handler compiled once always references the current chain and can never
 * observe a mix of two hook versions.
 */
export class ArtifactHookChain {
    before: ArtifactHookDefinition[] = [];
    around: ArtifactHookDefinition[] = [];
    after: ArtifactHookDefinition[] = [];
    errors: ArtifactHookDefinition[] = [];

    constructor(
        public readonly targetName: string,
        public readonly method: string,
    ) {}

    get hasHooks(): boolean {
        return this.before.length > 0
            || this.around.length > 0
            || this.after.length > 0
            || this.errors.length > 0;
    }

    update(definitions: ArtifactHookDefinition[]): this {
        const forMethod = definitions.filter(definition => definition.method === this.method);
        this.before = forMethod.filter(definition => definition.phase === "before").sort(byPriorityAscending);
        this.around = forMethod.filter(definition => definition.phase === "around").sort(byPriorityAscending);
        this.after = forMethod.filter(definition => definition.phase === "after").sort(byPriorityDescending);
        this.errors = forMethod.filter(definition => definition.phase === "error").sort(byPriorityAscending);
        return this;
    }

    async invoke(input: ArtifactHookInvocation): Promise<any> {
        const targetName = input.targetName;
        const request = input.request;
        const collector = request?.state?.debug ? getDebugCollector() : undefined;

        const context: any = {
            target: input.targetClass,
            instance: input.instance,
            method: input.method,
            phase: "before" as ArtifactHookPhase,
            args: input.args,
            ...(request ? {request} : {}),
            ...(input.signal ? {signal: input.signal} : {}),
        };

        const runPhase = async (
            definition: ArtifactHookDefinition,
            phase: ArtifactHookPhase,
            action: () => any,
            extra: any[] = [],
        ): Promise<{ignored?: unknown}> => {
            context.phase = phase
            const started = collector || metrics ? performance.now() : 0
            try {
                await action()
                if (collector) {
                    collector.step(
                        request,
                        "hook",
                        "ok",
                        performance.now() - started,
                        `${phase}:${targetName}.${input.method}`,
                    )
                }
                metrics.increment("hook_executions_total", {
                    phase,
                    target: targetName,
                    method: input.method,
                    result: "ok",
                })
                return {}
            } catch (error: any) {
                if (collector) {
                    collector.step(
                        request,
                        "hook",
                        "error",
                        performance.now() - started,
                        `${phase}:${targetName}.${input.method}`,
                    )
                }
                metrics.increment("hook_executions_total", {
                    phase,
                    target: targetName,
                    method: input.method,
                    result: "error",
                })
                if (phase !== "around" && shouldIgnoreException(definition.exceptionPolicy, error)) {
                    Logger.debug(
                        `[hook] ignored ${String((error as any)?.name ?? "Error")} in ` +
                        `${definition.hookName}.${definition.propertyKey} ` +
                        `(${phase}:${targetName}.${input.method})`,
                    )
                    return {ignored: error}
                }
                throw error
            } finally {
                if (collector || metrics) {
                    metrics.observe(
                        "hook_duration_seconds",
                        (performance.now() - started) / 1000,
                        {phase: context.phase, target: targetName, method: input.method},
                    )
                }
            }
        }

        let result: any
        let nextCalls = 0

        try {
            for (const definition of this.before) {
                await runPhase(
                    definition,
                    "before",
                    () => invokeHook(definition, context),
                )
            }

            const invokeTarget = async (): Promise<any> => {
                if (nextCalls > 0) {
                    throw new ArtifactHookError("HOOK_AROUND_INVALID", {
                        target: targetName,
                        method: input.method,
                        phase: "around",
                    })
                }
                nextCalls += 1
                result = await input.invoke()
                context.result = result
                return result
            }

            if (this.around.length) {
                let index = -1
                const dispatch = async (cursor: number): Promise<any> => {
                    if (cursor <= index) {
                        throw new ArtifactHookError("HOOK_AROUND_INVALID", {
                            target: targetName,
                            method: input.method,
                            phase: "around",
                        })
                    }
                    index = cursor
                    if (cursor >= this.around.length) return invokeTarget()

                    const definition = this.around[cursor]
                    let outcome: any
                    await runPhase(
                        definition,
                        "around",
                        async () => {
                            outcome = await invokeHook(definition, context, [() => dispatch(cursor + 1)])
                        },
                    )
                    return outcome
                }

                await dispatch(0)
                if (nextCalls === 0) {
                    throw new ArtifactHookError("HOOK_AROUND_INVALID", {
                        target: targetName,
                        method: input.method,
                        phase: "around",
                    })
                }
            } else {
                await invokeTarget()
            }

            for (const definition of this.after) {
                await runPhase(
                    definition,
                    "after",
                    () => invokeHook(definition, context),
                )
            }

            return result
        } catch (error: any) {
            context.error = error
            let finalError: any = error

            for (const definition of this.errors) {
                context.error = finalError
                try {
                    await runPhase(
                        definition,
                        "error",
                        () => invokeHook(definition, context),
                    )
                } catch (replacement: any) {
                    if (
                        replacement !== finalError
                        && shouldIgnoreException(definition.exceptionPolicy, replacement)
                    ) {
                        // The replacement was ignored: preserve the original error.
                        continue
                    }
                    finalError = replacement
                }
            }

            throw finalError
        }
    }
}
