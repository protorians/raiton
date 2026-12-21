import type { ModuleDefinition } from "../../types/module.ts";
import { normalizeCapabilityDefinitions } from "../../core/modules/capabilities.ts";
import { ModuleError } from "../../core/modules/errors.ts";

/**
 * Declare a module without writing a class.
 *
 * @example
 * ```ts
 * export const notifications = defineModule({
 *   name: "notifications",
 *   capabilities: [{name: "email", default: true}, {name: "sms"}],
 *   adapter: {name: "memory", create: () => new MemoryNotifier()},
 *   setup: async (context) => { ... },
 * })
 * ```
 */
export function defineModule<TConfig extends Record<string, any> = Record<string, any>>(
    definition: ModuleDefinition<TConfig>,
): ModuleDefinition<TConfig> {
    if (!definition?.name?.trim()) {
        throw new ModuleError("MODULE_INVALID", "A module must have a non-empty name");
    }
    const capabilities = normalizeCapabilityDefinitions(definition.capabilities);
    for (const required of definition.requires ?? []) {
        if (required === definition.name) {
            throw new ModuleError(
                "MODULE_INVALID",
                `Module "${definition.name}" cannot require itself`,
                definition.name,
            );
        }
    }
    return Object.freeze({
        ...definition,
        capabilities,
        requires: [...(definition.requires ?? [])],
        optionalRequires: [...(definition.optionalRequires ?? [])],
        provides: [...(definition.provides ?? [])],
    }) as ModuleDefinition<TConfig>;
}
