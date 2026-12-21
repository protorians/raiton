import "reflect-metadata";
import { LifetimeEnum } from "@protorians/core";
import { Injectable } from "../decorators/injection.decorator.ts";
import { METADATA_KEYS } from "../constants/decorators.constant.ts";
import { Injection } from "../../core/injection/index.ts";
import { KitRegistry } from "../../core/kits/registry.ts";
import { defineKit } from "./define.ts";
import type { KitContext, KitDefinition } from "../../types/kit.ts";

export interface KitOptions {
    name?: string;
    version?: string;
    description?: string;
    requires?: string[];
    capabilities?: KitDefinition["capabilities"];
    resources?: KitDefinition["resources"];
    compliance?: string[];
    metadata?: Record<string, unknown>;
}

export function Kit(options: KitOptions = {}) {
    return (target: any) => {
        const name = options.name || target.name;
        if (!name) throw new Error("A @Kit() class must have a name");
        Injectable(LifetimeEnum.SINGLETON, name)(target);
        Reflect.defineMetadata(METADATA_KEYS.KIT, { ...options, name }, target.prototype ?? target);
        KitRegistry.register(kitFromConstruct(target));
    };
}

export function getKitMetadata(target: any): KitOptions | undefined {
    const prototype = target?.prototype ?? target;
    return Reflect.getMetadata(METADATA_KEYS.KIT, prototype) ?? Reflect.getMetadata(METADATA_KEYS.KIT, target);
}

export function isKitConstruct(value: unknown): boolean {
    if (typeof value !== "function") return false;
    return Boolean(getKitMetadata(value));
}

export function kitFromConstruct(construct: any): KitDefinition {
    const metadata = getKitMetadata(construct) ?? {};
    return defineKit({
        name: metadata.name || construct.name,
        version: metadata.version,
        description: metadata.description,
        requires: metadata.requires,
        capabilities: metadata.capabilities,
        resources: metadata.resources,
        compliance: metadata.compliance,
        metadata: metadata.metadata,
        setup: async (context: KitContext) => {
            const instance = Injection.resolve<any>(construct);
            if (typeof instance?.setup === "function") {
                await instance.setup(context);
            }
        },
    });
}
