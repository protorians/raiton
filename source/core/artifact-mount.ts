import type { ApplicationInterface } from "../types/application.ts";
import type { ArtifactKind, ArtifactOrigin } from "../types/bridge.ts";
import type { ConstructorType } from "../types/contruct.ts";
import type { ArtifactClassification } from "../framework/artifacts.ts";
import { Injection } from "./injection/injection.ts";
import { compileController } from "./controller/compiler.ts";
import { ControllerRouteTracker } from "./controller/tracker.ts";
import { compileSocket } from "./socket/builder.ts";
import { compileMcp } from "./mcp/builder.ts";
import { compileScheduler } from "./scheduler/builder.ts";
import { compileEventSubscriber } from "./events/builder.ts";
import { ArtifactRegistry, artifactKey, type MountedArtifactRecord } from "./bridge/registry.ts";
import { BridgeError } from "./bridge/diagnostics.ts";
import { pluginFromConstruct } from "./plugins/metadata.ts";
import { isModuleConstruct, registerModuleConstruct } from "../framework/modules/decorators.ts";
import { isAgentConstruct, registerAgentConstruct } from "../framework/agents/decorators.ts";
import { isKitConstruct, kitFromConstruct } from "../framework/kits/decorators.ts";
import { ModuleRegistry } from "./modules/registry.ts";
import { AgentRegistry } from "./agents/store.ts";
import { KitRegistry } from "./kits/registry.ts";
import type { ModuleDefinition } from "../types/module.ts";
import type { AgentDefinition } from "../types/agent.ts";
import type { KitDefinition } from "../types/kit.ts";

function isModuleDefinition(value: unknown): value is ModuleDefinition {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        typeof (value as ModuleDefinition).name === "string" &&
        (Array.isArray((value as ModuleDefinition).capabilities) ||
            typeof (value as ModuleDefinition).setup === "function" ||
            (value as ModuleDefinition).adapter !== undefined ||
            (value as ModuleDefinition).requires !== undefined ||
            (value as ModuleDefinition).provides !== undefined)
    );
}

function isAgentDefinition(value: unknown): value is AgentDefinition {
    return Boolean(value) && typeof value === "object" && typeof (value as AgentDefinition).name === "string";
}

function isKitDefinition(value: unknown): value is KitDefinition {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        typeof (value as KitDefinition).name === "string" &&
        (Array.isArray((value as KitDefinition).capabilities) ||
            Array.isArray((value as KitDefinition).resources) ||
            Array.isArray((value as KitDefinition).compliance) ||
            typeof (value as KitDefinition).setup === "function")
    );
}

export function kindForClassification(classification: ArtifactClassification): ArtifactKind {
    switch (classification.channel) {
        case "hmr:controller":
            return "controller";
        case "hmr:socket":
            return "socket";
        case "hmr:mcp":
            return "mcp";
        case "hmr:scheduler":
            return "scheduler";
        case "hmr:event":
            return "event";
        case "hmr:plugin":
            return "plugin";
        case "hmr:module":
            return "module";
        case "hmr:agent":
            return "agent";
        case "hmr:kit":
            return "kit";
        default:
            return "di";
    }
}

export function isMountableClassification(classification: ArtifactClassification | null | undefined): boolean {
    return (
        Boolean(classification) &&
        [
            "hmr:controller",
            "hmr:socket",
            "hmr:mcp",
            "hmr:scheduler",
            "hmr:event",
            "hmr:plugin",
            "hmr:module",
            "hmr:agent",
            "hmr:kit",
        ].includes(classification!.channel)
    );
}

export interface MountArtifactOptions {
    origin: ArtifactOrigin;
    file?: string;
    package?: string;
    /** Module specifier or local path that exposed the artifact. */
    module?: string;
    /** Reject a DI name collision instead of silently keeping the existing class. */
    strictInjectables?: boolean;
}

/**
 * Reuse the existing compilers to mount an already imported artifact. This is
 * the single path shared by the suffix scan and the artifact bridge.
 */
export async function mountArtifact(
    construct: ConstructorType,
    kind: ArtifactKind,
    application: ApplicationInterface,
    options: MountArtifactOptions,
): Promise<MountedArtifactRecord> {
    const name = construct.name || (construct as any).constructor?.name || "AnonymousArtifact";

    if (kind === "di") {
        const adopted = Injection.adopt(construct);
        if (adopted.status === "collision" && options.strictInjectables) {
            const previousFile = adopted.existing ? Injection.getArtifactPath(adopted.name) : undefined;
            throw new BridgeError("BRIDGE_NAME_COLLISION", {
                message: `Injection name "${adopted.name}" is already used by another class`,
                action: 'Rename one of the classes or declare a unique name with @Injectable(lifetime, "vendor:name").',
                location: options.file ?? previousFile,
                entry: name,
            });
        }
        if (options.file) Injection.registerArtifactPath(adopted.name || name, options.file);
        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: adopted.name || name, file: options.file, package: options.package }),
            name: adopted.name || name,
            kind,
            origin: options.origin,
            construct,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    const adopted = Injection.adopt(construct);
    if (adopted.status === "collision" && options.strictInjectables) {
        throw new BridgeError("BRIDGE_NAME_COLLISION", {
            message: `Injection name "${adopted.name}" is already used by another class`,
            action: 'Rename one of the classes or declare a unique name with @Injectable(lifetime, "vendor:name").',
            location: options.file,
            entry: name,
        });
    }
    if (options.file) Injection.registerArtifactPath(name, options.file);

    if (kind === "artifact-hook") {
        const adopted = Injection.adopt(construct);
        if (adopted.status === "collision" && options.strictInjectables) {
            throw new BridgeError("BRIDGE_NAME_COLLISION", {
                message: `Injection name "${adopted.name}" is already used by another class`,
                action: 'Rename one of the classes or declare a unique name with @Injectable(lifetime, "vendor:name").',
                location: options.file,
                entry: name,
            });
        }
        if (options.file) Injection.registerArtifactPath(adopted.name || name, options.file);

        const registry = (application as any).artifactHooks;
        registry?.mountHookClass?.(construct, {
            origin: options.origin,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        });
        registry?.apply?.();

        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: adopted.name || name, file: options.file, package: options.package }),
            name: adopted.name || name,
            kind,
            origin: options.origin,
            construct,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    if (kind === "plugin") {
        const plugin = pluginFromConstruct(construct);
        const pluginName = plugin.name || name;
        application.register(plugin);

        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: pluginName, file: options.file, package: options.package }),
            name: pluginName,
            kind,
            origin: options.origin,
            construct,
            pluginName,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    if (kind === "module") {
        if (typeof construct === "function" && isModuleConstruct(construct)) {
            Injection.adopt(construct);
            if (options.file) Injection.registerArtifactPath(name, options.file);
            registerModuleConstruct(construct);
        } else if (!isModuleDefinition(construct)) {
            throw new BridgeError("BRIDGE_ARTIFACT_AMBIGUOUS", {
                message: `Module artifact "${name}" must default-export a @Module() class or a defineModule() object`,
                entry: name,
                location: options.file,
            });
        } else {
            ModuleRegistry.register(construct);
        }
        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: construct?.name ?? name, file: options.file, package: options.package }),
            name: construct?.name ?? name,
            kind,
            origin: options.origin,
            construct,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    if (kind === "agent") {
        if (typeof construct === "function" && isAgentConstruct(construct)) {
            Injection.adopt(construct);
            if (options.file) Injection.registerArtifactPath(name, options.file);
            registerAgentConstruct(construct);
        } else if (!isAgentDefinition(construct)) {
            throw new BridgeError("BRIDGE_ARTIFACT_AMBIGUOUS", {
                message: `Agent artifact "${name}" must default-export a @Agent() class or a defineAgent() object`,
                entry: name,
                location: options.file,
            });
        } else {
            AgentRegistry.register(construct);
        }
        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: construct?.name ?? name, file: options.file, package: options.package }),
            name: construct?.name ?? name,
            kind,
            origin: options.origin,
            construct,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    if (kind === "kit") {
        if (typeof construct === "function" && isKitConstruct(construct)) {
            Injection.adopt(construct);
            if (options.file) Injection.registerArtifactPath(name, options.file);
            KitRegistry.register(kitFromConstruct(construct));
        } else if (isKitDefinition(construct)) {
            KitRegistry.register(construct);
        } else {
            throw new BridgeError("BRIDGE_ARTIFACT_AMBIGUOUS", {
                message: `Kit artifact "${name}" must default-export a @Kit() class or a defineKit() object`,
                entry: name,
                location: options.file,
            });
        }
        const record: MountedArtifactRecord = {
            key: artifactKey({ kind, name: construct?.name ?? name, file: options.file, package: options.package }),
            name: construct?.name ?? name,
            kind,
            origin: options.origin,
            construct,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
            ...(options.module ? { module: options.module } : {}),
        };
        return ArtifactRegistry.add(record);
    }

    let routes: any[] | undefined;

    if (kind === "controller") {
        compileController(construct, application, {
            origin: options.origin === "scan" ? "scan" : "bridge",
            ...(options.origin === "scan" ? {} : { trackerKey: `bridge:${name}` }),
        });
        routes = ControllerRouteTracker.getRoutes(
            name,
            options.origin === "scan" ? "scan" : "bridge",
            options.origin === "scan" ? undefined : `bridge:${name}`,
        );
    } else if (kind === "socket") {
        compileSocket(construct);
    } else if (kind === "mcp") {
        compileMcp(construct);
    } else if (kind === "scheduler") {
        compileScheduler(construct);
    } else if (kind === "event") {
        await compileEventSubscriber(construct, {
            origin: options.origin,
            ...(options.file ? { file: options.file } : {}),
            ...(options.package ? { package: options.package } : {}),
        });
    }

    const record: MountedArtifactRecord = {
        key: artifactKey({ kind, name, file: options.file, package: options.package }),
        name,
        kind,
        origin: options.origin,
        construct,
        ...(options.file ? { file: options.file } : {}),
        ...(options.package ? { package: options.package } : {}),
        ...(options.module ? { module: options.module } : {}),
        ...(routes ? { routes } : {}),
    };
    return ArtifactRegistry.add(record);
}
