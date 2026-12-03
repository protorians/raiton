import {ModuleManager, MemoryModuleServices} from "../../core/modules/manager.ts";
import {ModuleRegistry} from "../../core/modules/registry.ts";
import type {ModuleDefinition} from "../../types/module.ts";

export interface ModuleHarness {
    manager: ModuleManager;
    services: MemoryModuleServices;
    install(definition?: ModuleDefinition): Promise<unknown>;
    close(): Promise<void>;
    reset(): void;
}

/**
 * Isolated module harness for tests. It never touches the global manager.
 */
export function createModuleHarness(): ModuleHarness {
    const services = new MemoryModuleServices();
    const manager = new ModuleManager({services});
    return {
        manager,
        services,
        install: (definition) => definition
            ? manager.install(definition)
            : manager.installAll(ModuleRegistry.list()),
        close: () => manager.stopAll(),
        reset: () => {
            ModuleRegistry.clear();
            services.clear();
            ModuleManager.reset();
        },
    };
}
