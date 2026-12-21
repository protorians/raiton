import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";
import { currentRequestContext } from "./context.ts";
import type { ArtifactHookRegistry } from "./registry.ts";

const WRAPPED = Symbol.for("raiton:artifact-hook:wrapped");

interface WrappedMethod {
    owner: any;
    method: string;
    original: PropertyDescriptor;
}

const prototypes = new WeakMap<object, Map<string, WrappedMethod>>();

function isControllerClass(target: any): boolean {
    const prototype = target?.prototype;
    if (!prototype) return false;
    const metadata =
        Reflect.getMetadata(METADATA_KEYS.CONTROLLERS, prototype) ??
        Reflect.getMetadata(METADATA_KEYS.CONTROLLERS, target);
    return (
        Boolean(metadata) &&
        (Array.isArray(metadata.routes) || Object.prototype.hasOwnProperty.call(metadata, "prefix"))
    );
}

function isGenerator(fn: any): boolean {
    return typeof fn === "function" && fn.constructor?.name === "GeneratorFunction";
}

function findDescriptor(target: any, method: string): WrappedMethod | undefined {
    let prototype = target?.prototype;
    while (prototype && prototype !== Object.prototype) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
        if (descriptor) {
            return { owner: prototype, method, original: descriptor };
        }
        prototype = Object.getPrototypeOf(prototype);
    }
    return undefined;
}

/**
 * Patch supported instance methods of an injectable target. Controllers are
 * intentionally excluded: their handler invokes the chain at the single route
 * call site instead, so they are never wrapped twice.
 */
export function applyArtifactHookWrappers(registry: ArtifactHookRegistry): void {
    for (const targetClass of registry.targets()) {
        if (isControllerClass(targetClass)) continue;
        wrapTarget(registry, targetClass);
    }
}

export function wrapTarget(registry: ArtifactHookRegistry, targetClass: any): void {
    if (!targetClass?.prototype || isControllerClass(targetClass)) return;

    for (const method of registry.methodsFor(targetClass)) {
        const found = findDescriptor(targetClass, method);
        if (!found) continue;
        if (found.original.get || found.original.set) continue;
        if (typeof found.original.value !== "function") continue;
        if (isGenerator(found.original.value)) continue;
        if ((found.original.value as any)[WRAPPED]) continue;

        const original = found.original.value;
        const wrapper = function (this: any, ...args: any[]) {
            const chain = registry.chainFor(targetClass, method);
            if (!chain?.hasHooks) {
                return original.apply(this, args);
            }
            return chain.invoke({
                targetClass,
                targetName: targetClass.name,
                instance: this,
                method,
                args,
                request: currentRequestContext(),
                invoke: () => original.apply(this, args),
            });
        };

        Object.defineProperty(wrapper, "name", { value: original.name, configurable: true });
        Object.defineProperty(wrapper, "length", { value: original.length, configurable: true });
        (wrapper as any)[WRAPPED] = true;

        Object.defineProperty(found.owner, method, {
            ...found.original,
            value: wrapper,
        });

        const entries = prototypes.get(found.owner) ?? new Map<string, WrappedMethod>();
        entries.set(method, found);
        prototypes.set(found.owner, entries);
    }
}

/** Restore the original prototype methods when a target has no hooks left. */
export function unwrapTarget(targetClass: any): void {
    const prototype = targetClass?.prototype;
    if (!prototype) return;
    const entries = prototypes.get(prototype);
    if (!entries) return;

    for (const [method, wrapped] of entries) {
        Object.defineProperty(wrapped.owner, method, wrapped.original);
    }
    prototypes.delete(prototype);
}

/**
 * Patch instance arrow-function properties. Prototype patching cannot reach
 * `method = () => …`; this runs for every instance created by the container.
 */
export function wrapInstance(registry: ArtifactHookRegistry, instance: any, construct: Function): void {
    if (!instance || typeof instance !== "object") return;
    if (isControllerClass(construct)) return;

    for (const method of registry.methodsFor(construct as any)) {
        if (!Object.prototype.hasOwnProperty.call(instance, method)) continue;
        const original = instance[method];
        if (typeof original !== "function" || original[WRAPPED]) continue;

        const wrapper = (...args: any[]) => {
            const chain = registry.chainFor(construct as any, method);
            if (!chain?.hasHooks) return original.apply(instance, args);
            return chain.invoke({
                targetClass: construct,
                targetName: (construct as any).name,
                instance,
                method,
                args,
                request: currentRequestContext(),
                invoke: () => original.apply(instance, args),
            });
        };
        (wrapper as any)[WRAPPED] = true;
        Object.defineProperty(wrapper, "name", { value: original.name, configurable: true });
        instance[method] = wrapper;
    }
}

/**
 * Install the per-registry instance hook once. Multiple applications can each
 * keep their own registry: each hook only patches classes it owns.
 */
export function installInstanceHook(registry: ArtifactHookRegistry): (instance: any, construct: Function) => void {
    const hook = (instance: any, construct: Function) => {
        if (!registry.hasTarget(construct)) return;
        wrapInstance(registry, instance, construct);
    };
    (registry as any).instanceHook = hook;
    return hook;
}
