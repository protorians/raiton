import "reflect-metadata";
import {LifetimeEnum} from "@protorians/core";
import {Injectable} from "../decorators/injection.decorator.ts";
import {METADATA_KEYS} from "../constants/decorators.constant.ts";
import {Injection} from "../../core/injection/index.ts";
import {ModuleRegistry} from "../../core/modules/registry.ts";
import {defineModule} from "./define.ts";
import type {
    ModuleCapabilityDefinition,
    ModuleContext,
    ModuleDefinition,
    ModuleHealth,
} from "../../types/module.ts";

export interface ModuleOptions {
    name?: string;
    version?: string;
    description?: string;
    requires?: string[];
    optionalRequires?: string[];
    provides?: string[];
    capabilities?: ModuleCapabilityDefinition[];
    defaultConfig?: Record<string, any>;
    /** Name of the adapter exposed by `createAdapter()`. */
    adapterName?: string;
}

interface ModuleClassInstance {
    setup?(context: ModuleContext): void | Promise<void>;
    teardown?(context: ModuleContext): void | Promise<void>;
    createAdapter?(context: ModuleContext): any;
    health?(context: ModuleContext): ModuleHealth | Promise<ModuleHealth>;
}

function instanceOf(construct: any): ModuleClassInstance {
    return Injection.resolve<ModuleClassInstance>(construct);
}

export function getModuleMetadata(target: any): ModuleOptions | undefined {
    const prototype = target?.prototype ?? target;
    return Reflect.getMetadata(METADATA_KEYS.MODULE, prototype)
        ?? Reflect.getMetadata(METADATA_KEYS.MODULE, target);
}

export function isModuleConstruct(value: unknown): boolean {
    if (typeof value !== "function") return false;
    return Boolean(getModuleMetadata(value));
}

/** Build the registry definition for a class decorated with `@Module()`. */
export function moduleFromConstruct(construct: any): ModuleDefinition {
    const metadata = getModuleMetadata(construct) ?? {};
    const name = metadata.name || construct.name;
    return defineModule({
        name,
        version: metadata.version,
        description: metadata.description,
        requires: metadata.requires,
        optionalRequires: metadata.optionalRequires,
        provides: metadata.provides,
        capabilities: metadata.capabilities,
        defaultConfig: metadata.defaultConfig,
        adapter: {
            name: metadata.adapterName || `${name}:default`,
            create: (context) => {
                const instance = instanceOf(construct);
                if (typeof instance.createAdapter === "function") {
                    return instance.createAdapter(context);
                }
                return {
                    name: metadata.adapterName || `${name}:default`,
                    health: () => instance.health?.(context) ?? {status: "ok" as const},
                };
            },
        },
        setup: async (context) => {
            const instance = instanceOf(construct);
            if (typeof instance.setup === "function") await instance.setup(context);
        },
        teardown: async (context) => {
            const instance = instanceOf(construct);
            if (typeof instance.teardown === "function") await instance.teardown(context);
        },
        health: async (context) => {
            const instance = instanceOf(construct);
            if (typeof instance.health === "function") return instance.health(context);
            return {status: "ok"};
        },
    });
}

/**
 * Declare a class-based module. The class is a DI singleton and may implement
 * `setup`, `teardown`, `createAdapter` and `health`.
 */
export function Module(options: ModuleOptions = {}) {
    return (target: any) => {
        const name = options.name || target.name;
        if (!name) {
            throw new Error("A @Module() class must have a name");
        }

        Injectable(LifetimeEnum.SINGLETON, name)(target);
        Reflect.defineMetadata(METADATA_KEYS.MODULE, {...options, name}, target.prototype ?? target);
        ModuleRegistry.register(moduleFromConstruct(target));
    };
}

/** Re-register a module class after a bridge or HMR reload. */
export function registerModuleConstruct(construct: any): void {
    if (!isModuleConstruct(construct)) return;
    ModuleRegistry.register(moduleFromConstruct(construct));
}
