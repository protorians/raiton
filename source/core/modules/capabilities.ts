import type {ModuleCapabilityDefinition, ModuleConfig, ModuleDefinition} from "../../types/module.ts";
import {ModuleError} from "./errors.ts";

export function normalizeCapabilityDefinitions(
    capabilities: ModuleCapabilityDefinition[] | undefined,
): ModuleCapabilityDefinition[] {
    if (!capabilities?.length) return [];
    const seen = new Set<string>();
    const output: ModuleCapabilityDefinition[] = [];
    for (const capability of capabilities) {
        if (!capability?.name?.trim()) {
            throw new ModuleError("MODULE_INVALID", "A capability must have a non-empty name");
        }
        if (seen.has(capability.name)) {
            throw new ModuleError(
                "MODULE_INVALID",
                `Capability "${capability.name}" is declared twice`,
            );
        }
        seen.add(capability.name);
        output.push({...capability});
    }
    return output;
}

/**
 * Resolve the effective capability set for a module.
 *
 * - an array selects exactly the listed capabilities (plus their transitive
 *   requirements);
 * - an object overrides the declared defaults;
 * - without a selection, capabilities whose `default` is not `false` are on.
 */
export function resolveCapabilities(
    definition: ModuleDefinition,
    config: ModuleConfig = {},
): Set<string> {
    const declared = normalizeCapabilityDefinitions(definition.capabilities);
    const index = new Map(declared.map(capability => [capability.name, capability]));
    const selection = config.capabilities;

    const explicitlyEnabled = new Set<string>();
    const explicitlyDisabled = new Set<string>();

    if (Array.isArray(selection)) {
        for (const name of selection) {
            if (!index.has(name)) {
                throw new ModuleError(
                    "MODULE_CAPABILITY_MISSING",
                    `Module "${definition.name}" does not declare capability "${name}"`,
                    definition.name,
                );
            }
            explicitlyEnabled.add(name);
        }
    } else if (selection && typeof selection === "object") {
        for (const [name, enabled] of Object.entries(selection)) {
            if (!index.has(name)) {
                throw new ModuleError(
                    "MODULE_CAPABILITY_MISSING",
                    `Module "${definition.name}" does not declare capability "${name}"`,
                    definition.name,
                );
            }
            if (enabled) explicitlyEnabled.add(name);
            else explicitlyDisabled.add(name);
        }
    }

    const enabled = new Set<string>();

    for (const capability of declared) {
        const selected = selection === undefined
            ? capability.default === true
            : explicitlyEnabled.has(capability.name);
        if (selected) enabled.add(capability.name);
    }

    // Enforce declared dependencies. A required capability is enabled unless it
    // was explicitly disabled, in which case the selection is contradictory.
    let changed = true;
    while (changed) {
        changed = false;
        for (const name of [...enabled]) {
            const capability = index.get(name);
            for (const required of capability?.requires ?? []) {
                if (!index.has(required)) {
                    throw new ModuleError(
                        "MODULE_CAPABILITY_MISSING",
                        `Capability "${name}" requires undeclared capability "${required}"`,
                        definition.name,
                    );
                }
                if (explicitlyDisabled.has(required)) {
                    throw new ModuleError(
                        "MODULE_CAPABILITY_MISSING",
                        `Capability "${name}" requires "${required}", which is explicitly disabled`,
                        definition.name,
                    );
                }
                if (!enabled.has(required)) {
                    enabled.add(required);
                    changed = true;
                }
            }
        }
    }

    return enabled;
}

export function assertCapabilities(
    definition: ModuleDefinition,
    requested: string[],
    enabled: ReadonlySet<string>,
): void {
    for (const name of requested) {
        if (!enabled.has(name)) {
            throw new ModuleError(
                "MODULE_CAPABILITY_MISSING",
                `Module "${definition.name}" requires capability "${name}"`,
                definition.name,
            );
        }
    }
}

/** Topological order for module dependencies. */
export function resolveModuleOrder(definitions: ModuleDefinition[]): ModuleDefinition[] {
    const index = new Map(definitions.map(definition => [definition.name, definition]));
    const output: ModuleDefinition[] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (definition: ModuleDefinition, chain: string[]): void => {
        if (visited.has(definition.name)) return;
        if (visiting.has(definition.name)) {
            throw new ModuleError(
                "MODULE_DEPENDENCY_MISSING",
                `Circular module dependency: ${[...chain, definition.name].join(" -> ")}`,
                definition.name,
            );
        }
        visiting.add(definition.name);
        for (const required of definition.requires ?? []) {
            const dependency = index.get(required);
            if (!dependency) {
                throw new ModuleError(
                    "MODULE_DEPENDENCY_MISSING",
                    `Module "${definition.name}" requires missing module "${required}"`,
                    definition.name,
                );
            }
            visit(dependency, [...chain, definition.name]);
        }
        visiting.delete(definition.name);
        visited.add(definition.name);
        output.push(definition);
    };

    for (const definition of definitions) visit(definition, []);
    return output;
}
