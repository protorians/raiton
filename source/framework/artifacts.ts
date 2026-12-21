import { Injection } from "../core/injection/index.ts";
import { Logger } from "@protorians/logger";
import type { ConstructorType } from "../types/index.ts";
import { Raiton } from "../core/raiton.ts";
import { compileScheduler } from "../core/scheduler/builder.ts";
import { compileMcp } from "../core/mcp/builder.ts";
import { METADATA_KEYS } from "./constants/decorators.constant.ts";
import { isPluginConstruct, pluginFromConstruct } from "../core/plugins/metadata.ts";
import { isHookForConstruct } from "../core/artifact-hooks/metadata.ts";
import { mountArtifact } from "../core/artifact-mount.ts";

/**
 * Un artefact middleware/hook peut être exporté sous deux formes : une classe
 * (instanciée par le conteneur) ou une fonction `(context) => …`. Instancier
 * systématiquement lève « function is not a constructor » dès que la fonction
 * est fléchée ou `async` — et un `function` classique, lui constructible, ne
 * doit pas être instancié non plus. On ne reconnaît donc que la syntaxe classe.
 */
function isClass(value: unknown): value is ConstructorType {
    if (typeof value !== "function") return false;
    if (!/^\s*class[\s{]/.test(Function.prototype.toString.call(value))) return false;
    try {
        Reflect.construct(Object, [], value);
        return true;
    } catch {
        return false;
    }
}

/**
 * Un artefact de middleware *décorateur* n'est pas enregistré dans le pipeline
 * racine : le remplacer l'y ajouterait et le ferait exécuter sur **toutes** les
 * requêtes. On ne remplace donc que les entrées déjà présentes.
 */
function isRegistered(registry: any, name: string): boolean {
    const normalized = name.toLowerCase();
    const stack = registry?.stack;
    if (Array.isArray(stack)) {
        return stack.some((entry: any) => {
            const entryName = typeof entry === "function" ? entry.name : entry?.name;
            return typeof entryName === "string" && entryName.toLowerCase() === normalized;
        });
    }
    const hooks = registry?.hooks;
    if (hooks instanceof Map) {
        return [...hooks.keys()].some((key) => typeof key === "string" && key.toLowerCase() === normalized);
    }
    return false;
}

export type HmrChannel =
    | "hmr:di"
    | "hmr:controller"
    | "hmr:socket"
    | "hmr:middleware"
    | "hmr:hook"
    | "hmr:plugin"
    | "hmr:mcp"
    | "hmr:health-check"
    | "hmr:scheduler"
    | "hmr:event"
    | "hmr:event-contract"
    | "hmr:module"
    | "hmr:agent"
    | "hmr:kit";

export interface ArtifactClassification {
    channel: HmrChannel;
    artifactType: string;
}

export const HMR_CHANNELS: Record<HmrChannel, readonly string[]> = {
    "hmr:di": [
        "service",
        "provider",
        "type",
        "interface",
        "repository",
        "database",
        "db",
        "util",
        "utility",
        "source",
        "use-case",
        "dto",
        "vm",
        "entity",
        "model",
        "schema",
        "validator",
        "strategy",
        "strategy-provider",
        "strategy-type",
        "resolver",
        "processor",
        "command-handler",
        "query-handler",
        "cqrs-handler",
        "auth-strategy",
    ],
    "hmr:controller": ["controller"],
    "hmr:socket": ["socket"],
    "hmr:middleware": ["middleware"],
    "hmr:hook": ["hook", "listener"],
    "hmr:plugin": ["plugin"],
    "hmr:mcp": ["mcp"],
    "hmr:health-check": ["health-check"],
    "hmr:scheduler": ["scheduler", "task", "cron", "job"],
    "hmr:event": ["subscriber", "consumer", "event-handler", "projector"],
    "hmr:event-contract": ["event", "event-contract"],
    "hmr:module": ["module"],
    "hmr:agent": ["agent"],
    "hmr:kit": ["kit"],
};

const ARTIFACT_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs"] as const;

/**
 * Lookup `type.extension` -> classification construit une seule fois.
 * `Artifacts.classify()` ne fait donc qu'un lookup par fichier au lieu de
 * parcourir tous les canaux et tous les types.
 */
const CLASSIFICATION_LOOKUP: Map<string, ArtifactClassification> = (() => {
    const lookup = new Map<string, ArtifactClassification>();
    for (const [channel, types] of Object.entries(HMR_CHANNELS)) {
        for (const artifactType of types) {
            for (const extension of ARTIFACT_EXTENSIONS) {
                lookup.set(`${artifactType}${extension}`, {
                    channel: channel as HmrChannel,
                    artifactType,
                });
            }
        }
    }
    return lookup;
})();

function artifactTypeOf(filename: string): string | null {
    const lower = filename.toLowerCase();
    const dot = lower.lastIndexOf(".");
    if (dot <= 0) return null;

    const extension = lower.slice(dot);
    if (!ARTIFACT_EXTENSIONS.includes(extension as any)) return null;

    const stem = lower.slice(0, dot);
    const typeDot = stem.lastIndexOf(".");
    if (typeDot === -1) return null;

    return stem.slice(typeDot + 1);
}

export class Artifacts {
    static readonly types: Set<string> = new Set();

    static readonly defaultTypes = [
        "service",
        "provider",
        "type",
        "interface",
        "repository",
        "database",
        "db",
        "util",
        "utility",
        "source",
        "controller",
        "socket",
        "middleware",
        "hook",
        "plugin",
        "event",
        "listener",
        "validator",
        "strategy",
        "strategy-provider",
        "strategy-type",
        "resolver",
        "processor",
        "command-handler",
        "query-handler",
        "cqrs-handler",
        "auth-strategy",
        "use-case",
        "dto",
        "vm",
        "entity",
        "model",
        "schema",
        "socket",
        "mcp",
        "health-check",
        "scheduler",
        "task",
        "cron",
        "job",
        "subscriber",
        "consumer",
        "event-handler",
        "projector",
        "event-contract",
        "module",
        "agent",
        "kit",
    ];

    static register(type: string) {
        this.types.add(type);
        return this;
    }

    static registerMany(...types: string[]) {
        for (const type of types) this.register(type);
        return this;
    }

    static is(filename: string) {
        const artifactType = artifactTypeOf(filename);
        return artifactType !== null && this.types.has(artifactType);
    }

    /**
     * The bridge file must never be classified as an artifact, even if a custom
     * type named `bridge` is registered.
     */
    static isBridge(filename: string): boolean {
        return /(^|[\\/])artifacts\.bridge\.(ts|mts|cts|js|mjs|cjs)$/.test(filename);
    }

    static classify(filename: string): ArtifactClassification | null {
        if (this.isBridge(filename)) return null;

        const artifactType = artifactTypeOf(filename);
        if (!artifactType) return null;

        const extension = filename.slice(filename.lastIndexOf(".")).toLowerCase();
        return CLASSIFICATION_LOOKUP.get(`${artifactType}${extension}`) ?? null;
    }

    static reload(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && Injection.has(name)) {
                if (filename) Injection.registerArtifactPath(name, filename);
                Injection.updateConstruct(name, mod as ConstructorType);
            }
        }
    }

    static reloadDi(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && Injection.has(name)) {
                if (filename) Injection.registerArtifactPath(name, filename);
                Injection.updateConstruct(name, mod as ConstructorType);
                Injection.invalidateCascade(name);
                const app = Raiton.thread?.application as any;
                app?.artifactHooks?.rebindTargetName?.(name, mod);
                void this.reloadRuntimeRegistries(name);
            }
        }
    }

    /**
     * Refresh registries that cache an instance (CQRS handlers, queue workers)
     * after a DI hot reload. Failures must never interrupt the HMR cycle.
     */
    private static async reloadRuntimeRegistries(name: string): Promise<void> {
        try {
            const [{ CqrsRegistry }, { QueueRegistry }, { QueueManager }] = await Promise.all([
                import("../core/cqrs/registry.ts"),
                import("../core/queues/registry.ts"),
                import("../core/queues/manager.ts"),
            ]);
            CqrsRegistry.invalidateInstance(name);
            for (const processor of QueueRegistry.processors()) {
                if (processor.construct.name !== name) continue;
                processor.instance = undefined;
                const manager = QueueManager.current;
                if (manager.isRunning) {
                    await manager.stopWorker(processor.queue, processor.name);
                    await manager.startWorker(processor);
                }
            }
        } catch (error: any) {
            Logger.debug("Runtime registry reload failed", error?.message ?? error);
        }
    }

    static reloadMiddleware(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        const app = Raiton.thread?.application;
        if (!app) return;

        const rootScope = (app as any).root;
        if (!rootScope?.middleware) return;

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && isRegistered(rootScope.middleware, name)) {
                if (typeof mod === "function") {
                    const instance = isClass(mod) ? new (mod as ConstructorType)() : mod;
                    rootScope.middleware.replace(name, instance);
                } else if (typeof mod === "object" && mod !== null) {
                    rootScope.middleware.replace(name, mod);
                }
            }
        }
    }

    static async reloadHook(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        const app = Raiton.thread?.application;
        if (!app) return;

        const rootScope = (app as any).root;
        const registry = (app as any).artifactHooks;

        for (const mod of Object.values(modulo)) {
            if (typeof mod === "function" && isHookForConstruct(mod)) {
                const name = (mod as any).name;
                if (name && filename) Injection.registerArtifactPath(name, filename);
                // Replace the whole hook class atomically: a phase removed from
                // the source must disappear, not survive as a stale entry.
                registry?.removeByHookName?.(name);
                await mountArtifact(mod as any, "artifact-hook", app, {
                    origin: "scan",
                    ...(filename ? { file: filename } : {}),
                });
                registry?.apply?.();
                continue;
            }

            if (!rootScope?.hooks) continue;

            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && isRegistered(rootScope.hooks, name)) {
                if (typeof mod === "function") {
                    const instance = isClass(mod) ? new (mod as ConstructorType)() : mod;
                    rootScope.hooks.replaceAll(name, instance);
                } else if (typeof mod === "object" && mod !== null) {
                    rootScope.hooks.replaceAll(name, mod);
                }
            }
        }
    }

    /** Remove every artifact hook discovered in a deleted file. */
    static unloadHookFile(filename: string): void {
        const app = Raiton.thread?.application as any;
        if (!app?.artifactHooks) return;
        app.artifactHooks.removeByFile(filename);
        for (const name of Injection.getArtifactNames(filename)) {
            Injection.invalidateCascade(name);
        }
        app.artifactHooks.apply();
    }

    static reloadPlugin(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        const app = Raiton.thread?.application;
        if (!app) return;

        for (const mod of Object.values(modulo)) {
            if (!isPluginConstruct(mod)) continue;

            const plugin = pluginFromConstruct(mod);
            const name = plugin.name || mod.name;
            if (!name) continue;

            if (filename) Injection.registerArtifactPath(name, filename);

            // The new module evaluation already replaced the DI definition.
            // Invalidate cached instances before mounting the new plugin.
            if (Injection.has(name)) Injection.updateConstruct(name, mod as ConstructorType);
            else Injection.adopt(mod as ConstructorType);
            Injection.invalidateCascade(name);

            // Already-installed plugins keep their mounted effects until the
            // next restart; only newly added plugin artifacts are mounted.
            if (!app.plugins.some((entry) => entry.name === name)) {
                app.register(mod);
            }
        }
    }

    static reloadMcp(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        const app = Raiton.thread?.application;
        if (!app) return;

        const rootScope = (app as any).root;
        if (!rootScope?.router) return;

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && typeof mod === "function") {
                Injection.invalidateCascade(name);
                if (filename) Injection.registerArtifactPath(name, filename);
                compileMcp(mod);
            }
        }
    }

    static reloadScheduler(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && typeof mod === "function") {
                Injection.invalidateCascade(name);
                if (filename) Injection.registerArtifactPath(name, filename);
                compileScheduler(mod);
            }
        }
    }

    static async reloadEvent(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");
        const { compileEventSubscriber } = await import("../core/events/builder.ts");

        for (const mod of Object.values(modulo)) {
            if (typeof mod !== "function") continue;
            const metadata = mod.prototype
                ? Reflect.getMetadata(METADATA_KEYS.EVENT_SUBSCRIBER, mod.prototype)
                : undefined;
            if (!metadata) continue;
            const name = metadata.name || mod.name;
            if (!name) continue;
            Injection.registerArtifactPath(name, filename ?? "");
            await compileEventSubscriber(mod, { file: filename, origin: "scan" });
        }
    }

    static async reloadEventContract(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");
        const { discoverEventContracts } = await import("../core/events/builder.ts");
        return discoverEventContracts(modulo, filename, "scan");
    }

    static async reloadModule(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");
        const [{ ModuleRegistry }, { isModuleConstruct, registerModuleConstruct }] = await Promise.all([
            import("../core/modules/registry.ts"),
            import("./modules/decorators.ts"),
        ]);
        for (const mod of Object.values(modulo)) {
            if (typeof mod === "function" && isModuleConstruct(mod)) {
                if (filename) Injection.registerArtifactPath(mod.name, filename);
                Injection.invalidateCascade(mod.name);
                registerModuleConstruct(mod);
                continue;
            }
            if (mod && typeof mod === "object" && typeof (mod as any).name === "string") {
                ModuleRegistry.register(mod as any);
            }
        }
    }

    static async reloadKit(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");
        const [{ KitRegistry }, { isKitConstruct, kitFromConstruct }] = await Promise.all([
            import("../core/kits/registry.ts"),
            import("./kits/decorators.ts"),
        ]);
        for (const mod of Object.values(modulo)) {
            if (typeof mod === "function" && isKitConstruct(mod)) {
                if (filename) Injection.registerArtifactPath(mod.name, filename);
                Injection.invalidateCascade(mod.name);
                KitRegistry.register(kitFromConstruct(mod));
                continue;
            }
            if (mod && typeof mod === "object" && typeof (mod as any).name === "string") {
                KitRegistry.register(mod as any);
            }
        }
    }

    static async reloadAgent(modulo: any, filename?: string) {
        if (Raiton.thread?.builder.options.serve === false)
            return Logger.warn("Artifact reload is only available in development mode");
        const [{ AgentRegistry }, { isAgentConstruct }, { registerAgentConstruct }] = await Promise.all([
            import("../core/agents/store.ts"),
            import("../core/agents/builder.ts"),
            import("./agents/decorators.ts"),
        ]);
        for (const mod of Object.values(modulo)) {
            if (typeof mod === "function" && isAgentConstruct(mod)) {
                if (filename) Injection.registerArtifactPath(mod.name, filename);
                Injection.invalidateCascade(mod.name);
                registerAgentConstruct(mod);
                continue;
            }
            if (mod && typeof mod === "object" && typeof (mod as any).name === "string") {
                AgentRegistry.register(mod as any);
            }
        }
    }
}
