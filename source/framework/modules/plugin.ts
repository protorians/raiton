import { ModuleManager } from "../../core/modules/manager.ts";
import { ModuleRegistry } from "../../core/modules/registry.ts";
import type { ModuleDefinition } from "../../types/module.ts";

/**
 * Install modules registered by the scan or the bridge.
 *
 * `Application` and `RaitonThread` call this after artifact mounting, so
 * modules can inject services and expose capabilities before the server starts.
 */
export async function installModules(definitions?: ModuleDefinition[]) {
    return ModuleManager.current.installAll(definitions ?? ModuleRegistry.list());
}

/**
 * Plugin facade for applications that prefer explicit registration.
 *
 * @example
 * ```ts
 * app.register(modulePlugin())
 * ```
 */
export function modulePlugin(definitions?: ModuleDefinition[]) {
    return {
        name: "modules",
        async setup() {
            await installModules(definitions);
        },
    };
}
