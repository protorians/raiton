import "reflect-metadata";
import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";
import type { ArtifactHookMethodMetadata, HookableMetadata, HookForMetadata } from "../../types/index.ts";

function constructorOf(target: any): any {
    return target?.prototype ?? target;
}

export function getHookableMetadata(target: any): HookableMetadata | undefined {
    if (!target) return undefined;
    return (
        Reflect.getMetadata(METADATA_KEYS.HOOKABLE, constructorOf(target)) ??
        Reflect.getMetadata(METADATA_KEYS.HOOKABLE, target) ??
        undefined
    );
}

export function isHookableConstruct(target: any): boolean {
    return Boolean(getHookableMetadata(target));
}

export function getHookForMetadata(target: any): HookForMetadata | undefined {
    if (!target) return undefined;
    return (
        Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, constructorOf(target)) ??
        Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, target) ??
        undefined
    );
}

export function isHookForConstruct(target: any): boolean {
    return typeof target === "function" && Boolean(getHookForMetadata(target));
}

export function getArtifactHookMethods(target: any): ArtifactHookMethodMetadata[] {
    if (!target) return [];
    return (
        Reflect.getMetadata(METADATA_KEYS.ARTIFACT_HOOKS, constructorOf(target)) ??
        Reflect.getMetadata(METADATA_KEYS.ARTIFACT_HOOKS, target) ??
        []
    );
}

export function findMethodDescriptor(target: any, method: string): PropertyDescriptor | undefined {
    let prototype = target?.prototype;
    while (prototype && prototype !== Object.prototype) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
        if (descriptor) return descriptor;
        prototype = Object.getPrototypeOf(prototype);
    }
    return undefined;
}

export function methodOwner(target: any, method: string): any | undefined {
    let prototype = target?.prototype;
    while (prototype && prototype !== Object.prototype) {
        if (Object.prototype.hasOwnProperty.call(prototype, method)) return prototype;
        prototype = Object.getPrototypeOf(prototype);
    }
    return undefined;
}

export interface MethodSupport {
    supported: boolean;
    inherited?: boolean;
    reason?: "unknown" | "static" | "accessor" | "generator" | "private" | "not-function";
}

export function classifyMethod(target: any, method: string): MethodSupport {
    if (method.startsWith("#")) return { supported: false, reason: "private" };

    const descriptor = findMethodDescriptor(target, method);
    if (!descriptor) {
        if (typeof target?.[method] === "function") {
            return { supported: false, reason: "static" };
        }
        return { supported: false, reason: "unknown" };
    }
    if (descriptor.get || descriptor.set) return { supported: false, reason: "accessor" };
    if (typeof descriptor.value !== "function") return { supported: false, reason: "not-function" };
    if (descriptor.value.constructor?.name === "GeneratorFunction") {
        return { supported: false, reason: "generator" };
    }

    const owner = methodOwner(target, method);
    return {
        supported: true,
        inherited: Boolean(owner && owner !== target.prototype),
    };
}
