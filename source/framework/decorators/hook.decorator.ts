import "reflect-metadata";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {LifetimeEnum} from "@protorians/core";
import {Injectable} from "./injection.decorator.ts";
import {Injection} from "../../core/injection/index.ts";
import {METADATA_KEYS} from "../constants/decorators.constant.ts";
import type {
    ArtifactHookMethodMetadata,
    ArtifactHookPhase,
    ArtifactHookPhaseOptions,
    HookableMetadata,
    HookableOptions,
    HookForMetadata,
    HookForOptions,
} from "../../types/index.ts";

const DECORATOR_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

function decoratorSourceFile(): string | undefined {
    const stack = new Error().stack;
    if (!stack) return undefined;

    const candidates: string[] = [];
    for (const line of stack.split("\n").slice(1)) {
        const match = line.match(/\(([^()]+):\d+:\d+\)$/)
            ?? line.match(/at (?:async )?(.+):\d+:\d+$/);
        let filename = match?.[1]?.trim();
        if (!filename) continue;
        if (filename.startsWith("file://")) {
            try {
                filename = fileURLToPath(filename);
            } catch {
                continue;
            }
        }
        if (!path.isAbsolute(filename)) continue;
        if (filename.startsWith(`${DECORATOR_DIRECTORY}${path.sep}`)) continue;
        candidates.push(filename);
    }

    const meaningful = candidates.filter(
        filename => !filename.includes(`${path.sep}reflect-metadata${path.sep}`),
    );
    return meaningful.find(filename => !filename.includes(`${path.sep}node_modules${path.sep}`))
        ?? meaningful[meaningful.length - 1];
}

function defineBoth(key: symbol, value: unknown, target: any): void {
    const prototype = target?.prototype ?? target;
    Reflect.defineMetadata(key, value, prototype);
    Reflect.defineMetadata(key, value, target);
}

/**
 * Mark a class as hookable and control which methods are exposed.
 *
 * Hookable targets must still be injectable to be mounted; controllers,
 * services and repositories already are. A plain class receives singleton
 * injectable metadata automatically.
 */
export function Hookable(options: HookableOptions = {}) {
    return (target: any) => {
        const metadata: HookableMetadata = {
            ...options,
            name: target.name,
            construct: target,
        };
        if (!Reflect.getMetadata(METADATA_KEYS.CONTAINER, target)) {
            Injectable(LifetimeEnum.SINGLETON, target.name)(target);
        }
        defineBoth(METADATA_KEYS.HOOKABLE, metadata, target);
    };
}

/**
 * Declare a class that observes a hookable target. The hook class is mounted
 * as a singleton injectable, exactly like a plugin class.
 */
export function HookFor(Target: any, options: HookForOptions = {}) {
    return (target: any) => {
        const name = target.name;
        let metadata: HookForMetadata = Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, target.prototype)
            ?? Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, target)
            ?? {
                ...options,
                name,
                target: Target,
                targetName: Target?.name ?? "UnknownTarget",
                hooks: [],
            };

        // Method decorators are applied before the class decorator by the
        // legacy TypeScript decorator transform. Merge declarations collected
        // on the prototype so `@Before("m")` never fails at class-definition
        // time and is visible to @HookFor.
        const collected: ArtifactHookMethodMetadata[] = Reflect.getMetadata(
            METADATA_KEYS.ARTIFACT_HOOKS,
            target.prototype,
        ) ?? [];
        metadata = {
            ...metadata,
            ...options,
            name,
            target: Target,
            targetName: Target?.name ?? "UnknownTarget",
            hooks: [...metadata.hooks, ...collected.filter(item => !metadata.hooks.includes(item))],
        };

        Injectable(LifetimeEnum.SINGLETON, name)(target);
        defineBoth(METADATA_KEYS.HOOK_FOR, metadata, target);

        const source = decoratorSourceFile();
        if (source) Injection.registerArtifactPath(name, source);
    };
}

function phaseDecorator(
    phase: ArtifactHookPhase,
    method: string,
    options: ArtifactHookPhaseOptions = {},
) {
    return (target: any, propertyKey: string) => {
        const declarations: ArtifactHookMethodMetadata[] = Reflect.getMetadata(
            METADATA_KEYS.ARTIFACT_HOOKS,
            target,
        ) ?? [];
        const declaration: ArtifactHookMethodMetadata = {
            phase,
            method,
            propertyKey,
            order: declarations.length,
            ...(options.priority !== undefined ? {priority: options.priority} : {}),
            ...(options.exceptionPolicy ? {exceptionPolicy: options.exceptionPolicy} : {}),
        };
        declarations.push(declaration);
        Reflect.defineMetadata(METADATA_KEYS.ARTIFACT_HOOKS, declarations, target);
        if (target?.constructor) {
            Reflect.defineMetadata(METADATA_KEYS.ARTIFACT_HOOKS, declarations, target.constructor);
        }

        // If @HookFor already ran (unusual bundler transform), keep its view
        // in sync immediately instead of waiting for the class decorator.
        const metadata: HookForMetadata | undefined = Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, target)
            ?? Reflect.getMetadata(METADATA_KEYS.HOOK_FOR, target?.constructor);
        if (metadata) {
            metadata.hooks.push(declaration);
            defineBoth(METADATA_KEYS.HOOK_FOR, metadata, target.constructor ?? target);
        }
    };
}

/** Observe a target method before it is invoked. */
export function Before(method: string, options: ArtifactHookPhaseOptions = {}) {
    return phaseDecorator("before", method, options);
}

/** Observe the result of a target method after a successful invocation. */
export function After(method: string, options: ArtifactHookPhaseOptions = {}) {
    return phaseDecorator("after", method, options);
}

/** Wrap the target method. `next` must be called exactly once. */
export function Around(method: string, options: ArtifactHookPhaseOptions = {}) {
    return phaseDecorator("around", method, options);
}

/** Observe an error raised by the target method or another hook. */
export function OnError(method: string, options: ArtifactHookPhaseOptions = {}) {
    return phaseDecorator("error", method, options);
}
