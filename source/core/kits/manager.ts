import type { KitCapability, KitDefinition, KitState } from "../../types/kit.ts";
import { KitError } from "./errors.ts";

export function normalizeKitCapabilities(capabilities: KitCapability[] | undefined): KitCapability[] {
    if (!capabilities?.length) return [];
    const seen = new Set<string>();
    const output: KitCapability[] = [];
    for (const capability of capabilities) {
        if (!capability?.name?.trim()) {
            throw new KitError("KIT_INVALID", "A kit capability must have a non-empty name");
        }
        if (seen.has(capability.name)) {
            throw new KitError("KIT_INVALID", `Kit capability "${capability.name}" is declared twice`);
        }
        seen.add(capability.name);
        output.push({ ...capability });
    }
    return output;
}

export function resolveKitCapabilities(
    kit: KitDefinition,
    selection?: string[] | Record<string, boolean>,
): Set<string> {
    const declared = normalizeKitCapabilities(kit.capabilities);
    const enabled = new Set<string>();
    if (Array.isArray(selection)) {
        for (const name of selection) {
            if (!declared.some((capability) => capability.name === name)) {
                throw new KitError("KIT_INVALID", `Kit "${kit.name}" does not declare capability "${name}"`, kit.name);
            }
            enabled.add(name);
        }
    } else if (selection && typeof selection === "object") {
        for (const capability of declared) {
            if (selection[capability.name] ?? capability.default === true) enabled.add(capability.name);
        }
    } else {
        for (const capability of declared) {
            if (capability.default === true) enabled.add(capability.name);
        }
    }
    return enabled;
}

export interface KitInstallOptions {
    capabilities?: string[] | Record<string, boolean>;
    services?: {
        get<T = unknown>(token: string): T | undefined;
        set<T = unknown>(token: string, value: T): void;
        has(token: string): boolean;
    };
}

export async function installKit(kit: KitDefinition, options: KitInstallOptions = {}): Promise<KitState> {
    const capabilities = resolveKitCapabilities(kit, options.capabilities);
    const services = options.services ?? new Map<string, unknown>();
    const locator =
        services instanceof Map
            ? {
                  get: <T = unknown>(token: string) => services.get(token) as T | undefined,
                  set: <T = unknown>(token: string, value: T) => {
                      services.set(token, value);
                  },
                  has: (token: string) => services.has(token),
              }
            : services;
    try {
        await kit.setup?.({
            name: kit.name,
            definition: kit,
            enabledCapabilities: capabilities,
            services: locator,
        });
        locator.set(kit.name, kit);
        return { name: kit.name, status: "installed", definition: kit, capabilities: [...capabilities] };
    } catch (error: any) {
        return {
            name: kit.name,
            status: "failed",
            definition: kit,
            capabilities: [...capabilities],
            error: error?.message ?? String(error),
        };
    }
}
