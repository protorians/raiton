import fs from "node:fs";
import path from "node:path";
import { RaitonConfig } from "../core/config/config.ts";
import { RaitonThread } from "../core/thread.ts";
import { Raiton } from "../core/raiton.ts";
import { Injection } from "../core/injection/injection.ts";
import { Artifacts } from "../framework/artifacts.ts";
import { getMcpServerRegistry } from "../core/mcp/metadata.ts";
import { METADATA_KEYS } from "../framework/constants/index.ts";
import { contractToJsonSchema, isCompositeInput, type RouteContract } from "../contracts/index.ts";
import { MANIFEST_SCHEMA_VERSION, type ProjectManifest, type ProjectRouteManifest } from "./schema.ts";
import { getRouteContract } from "../contracts/decorators.ts";
import { defaultExample, errorsForRoute, fillPathParams } from "../debug/examples.ts";
import { ArtifactRegistry } from "../core/bridge/registry.ts";
import { BridgeLoader } from "../core/bridge/loader.ts";
import type { BridgeManifestSection } from "../types/bridge.ts";
import { EventBusManager } from "../core/events/manager.ts";
import type { EventsManifest } from "./schema.ts";
import { AuthRegistry } from "../core/auth/registry.ts";
import { buildSecuritySchemes } from "../framework/auth/openapi.ts";
import { GraphQLRegistry } from "../core/graphql/registry.ts";
import { GRAPHQL_CAPABILITIES } from "../core/graphql/capabilities.ts";
import { QueueRegistry } from "../core/queues/registry.ts";
import { CqrsRegistry } from "../core/cqrs/registry.ts";
import { AUTH_CAPABILITIES } from "../framework/auth/capabilities.ts";
import { QUEUE_CAPABILITIES } from "../framework/queues/capabilities.ts";
import { CQRS_CAPABILITIES } from "../framework/cqrs/capabilities.ts";
import { hasAsyncLocalStorage } from "../core/artifact-hooks/context.ts";
import { ModuleManager } from "../core/modules/manager.ts";
import { AgentRegistry } from "../core/agents/store.ts";
import { KitRegistry } from "../core/kits/registry.ts";
import { PqcRuntime } from "../core/pqc/runtime.ts";
import { detectRuntimeCapabilities } from "../framework/runtime/capabilities.ts";
import type { PqcManifest } from "./schema.ts";
import type { AgentManifest, KitManifest, ModuleManifest } from "./schema.ts";

import pkg from "../../package.json" with { type: "json" };

export interface GenerateManifestOptions {
    workdir?: string;
    /** Rebuild even when a cached manifest exists. */
    refresh?: boolean;
}

let cachedManifest: ProjectManifest | null = null;
let cachedWorkdir: string | null = null;

export function invalidateManifest(): void {
    cachedManifest = null;
    cachedWorkdir = null;
}

export function manifestCache(): { cached: boolean; workdir: string | null } {
    return { cached: Boolean(cachedManifest), workdir: cachedWorkdir };
}

function describeType(value: any): string {
    if (Array.isArray(value)) return "array";
    if (value === null) return "null";
    return typeof value;
}

function resolveRoot(workdir: string): string {
    return path.resolve(workdir, RaitonConfig.get("rootDir") || "./");
}

function relative(workdir: string, filename: string): string {
    return path.relative(workdir, filename).split(path.sep).join("/");
}

function schemaName(schema: any): string | undefined {
    if (!schema) return undefined;
    return schema.title || schema.$id || schema.type || "object";
}

function routeLine(filename: string, propertyKey: string): number {
    try {
        if (!filename || !fs.existsSync(filename)) return 0;
        const lines = fs.readFileSync(filename, "utf-8").split(/\r?\n/);
        const pattern = new RegExp(`\\b${propertyKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(`);
        const index = lines.findIndex((line) => pattern.test(line));
        return index >= 0 ? index + 1 : 0;
    } catch {
        return 0;
    }
}

function routeContracts(handler: any, controllerClass: any, propertyKey: string): RouteContract | undefined {
    return (handler as any)?._raitonContract ?? getRouteContract(controllerClass, propertyKey);
}

function buildRoutes(workdir: string): ProjectRouteManifest[] {
    const app: any = RaitonThread.current?.application;
    const router = app?.root?.router;
    if (!router) return [];

    const output: ProjectRouteManifest[] = [];

    const metricsPath = RaitonConfig.getObservability().metricsPath;

    for (const route of router.getRoutes()) {
        const meta = (route.handler as any)?._raitonMeta;
        if (!meta) {
            // Framework routes (health, manual `app.get`, MCP endpoints) carry
            // no controller metadata but are still part of the inventory.
            // Internal tooling routes are excluded from the public inventory.
            if ((route.handler as any)?._raitonInternal) continue;
            if (route.path.startsWith("/__dev") || route.path === metricsPath) continue;
            output.push({
                method: String(route.method).toUpperCase(),
                path: route.version ? `/${route.version}${route.path}` : route.path,
                version: route.version,
                controller: "Application",
                handler: route.name || "handler",
                file: "",
                line: 0,
            });
            continue;
        }
        const { routeMeta, controllerMeta, controllerClass } = meta;
        const controllerName = controllerClass?.name ?? "Controller";
        const file = Injection.getArtifactPath(controllerName) ?? "";
        const contract = routeContracts(route.handler, controllerClass, routeMeta.propertyKey);
        const ownership = ArtifactRegistry.routeInfo(route);

        const inputSchema =
            contract?.input && !isCompositeInput(contract.input)
                ? contractToJsonSchema(contract.input)
                : contract?.input && isCompositeInput(contract.input) && contract.input.body
                  ? contractToJsonSchema(contract.input.body)
                  : undefined;
        const outputSchema = contract?.output ? contractToJsonSchema(contract.output) : undefined;
        const composite = contract?.input && isCompositeInput(contract.input) ? contract.input : undefined;
        const querySchema = composite?.query ? contractToJsonSchema(composite.query) : undefined;
        const paramsSchema = composite?.params ? contractToJsonSchema(composite.params) : undefined;
        const headersSchema = composite?.headers ? contractToJsonSchema(composite.headers) : undefined;

        const routePath = `${controllerMeta.prefix ?? ""}${routeMeta.path}`.replace(/\/+/g, "/") || "/";
        const examples = [...(contract?.examples ?? [])];
        if (!examples.some((example) => example.name === "default")) {
            examples.unshift(
                defaultExample({
                    bodySchema: inputSchema,
                    paramsSchema,
                    querySchema,
                    headersSchema,
                    expectedStatus: 200,
                }),
            );
        }
        const completedExamples = examples.map((example) => fillPathParams(example, routePath, paramsSchema));

        output.push({
            method: String(routeMeta.method).toUpperCase(),
            path: routePath,
            version: route.version,
            controller: controllerName,
            handler: String(routeMeta.propertyKey),
            file: file ? relative(workdir, file) : "",
            line: routeLine(file, String(routeMeta.propertyKey)),
            input: schemaName(inputSchema),
            output: schemaName(outputSchema),
            inputSchema,
            outputSchema,
            ...(querySchema ? { querySchema } : {}),
            ...(paramsSchema ? { paramsSchema } : {}),
            ...(headersSchema ? { headersSchema } : {}),
            examples: completedExamples,
            errors: errorsForRoute(contract),
            ...(ownership
                ? {
                      origin: ownership.origin === "scan" ? "scan" : "bridge",
                      ...(ownership.package ? { package: ownership.package } : {}),
                      ...(ownership.module ? { module: ownership.module } : {}),
                  }
                : { origin: "scan" }),
        });
    }

    output.sort((left, right) => `${left.path}:${left.method}`.localeCompare(`${right.path}:${right.method}`));
    return output;
}

function dependencyName(value: any): string | undefined {
    if (!value) return undefined;
    if (typeof value === "string") return value;
    if (typeof value === "function") {
        const metadata = Reflect.getMetadata(METADATA_KEYS.CONTAINER, value);
        return metadata?.name ?? value.name;
    }
    return undefined;
}

function buildInjection(): Record<string, string[]> {
    const graph: Record<string, string[]> = {};

    for (const definition of Injection.classes.values()) {
        const dependencies: string[] = [];
        const parameters = Reflect.getMetadata(METADATA_KEYS.INJECT_PARAMETERS, definition.construct) || [];
        const designParameters = Reflect.getMetadata("design:paramtypes", definition.construct) || [];
        const length = Math.max(parameters.length, designParameters.length);

        for (let index = 0; index < length; index++) {
            const name = dependencyName(parameters[index]) ?? dependencyName(designParameters[index]);
            if (name) dependencies.push(name);
        }

        const properties = Reflect.getMetadata(METADATA_KEYS.INJECT_PROPERTIES, definition.construct);
        if (properties) {
            for (const value of properties.values()) {
                const name = dependencyName(value);
                if (name) dependencies.push(name);
            }
        }

        graph[definition.name] = [...new Set(dependencies)];
    }

    return graph;
}

function buildArtifacts(workdir: string): string[] {
    const root = resolveRoot(workdir);
    if (!fs.existsSync(root)) return [];
    const found = new Set<string>();

    try {
        for (const entry of fs.readdirSync(root, { recursive: true })) {
            const filename = path.join(root, String(entry));
            const classification = Artifacts.classify(filename);
            if (classification) found.add(classification.artifactType);
        }
    } catch {
        // A missing or unreadable source tree is reported by `doctor`.
    }

    return [...found].sort();
}

const ENV_PATTERNS = [
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    /process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g,
    /\benv\(\s*["']([A-Z][A-Z0-9_]*)["']/g,
];

function buildEnv(workdir: string): string[] {
    const root = resolveRoot(workdir);
    const names = new Set<string>();

    const collect = (content: string) => {
        for (const pattern of ENV_PATTERNS) {
            pattern.lastIndex = 0;
            let match: RegExpExecArray | null;
            while ((match = pattern.exec(content))) names.add(match[1]);
        }
    };

    if (fs.existsSync(root)) {
        try {
            for (const entry of fs.readdirSync(root, { recursive: true })) {
                const file = path.join(root, String(entry));
                if (!/\.(ts|tsx|js|mjs|cjs|mts|cts)$/.test(file)) continue;
                collect(fs.readFileSync(file, "utf-8"));
            }
        } catch {
            // Ignore unreadable files.
        }
    }

    for (const envFile of [".env.example", ".env.sample"]) {
        const filename = path.join(workdir, envFile);
        if (!fs.existsSync(filename)) continue;
        for (const line of fs.readFileSync(filename, "utf-8").split(/\r?\n/)) {
            const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=/);
            if (match) names.add(match[1]);
        }
    }

    return [...names].sort();
}

function buildEvents(workdir: string): EventsManifest {
    const manager = EventBusManager.current;
    const contracts = manager.getContractCatalog().map((contract) => ({
        ...contract,
        origin: contract.origin === "package" ? "bridge" : contract.origin,
        ...(contract.file ? { file: relative(workdir, contract.file) } : {}),
    }));
    const subscribers = manager.getSubscribers().map((subscriber) => ({
        ...subscriber,
        origin: subscriber.origin === "package" ? "bridge" : subscriber.origin,
        ...(subscriber.file ? { file: relative(workdir, subscriber.file) } : {}),
    }));
    return {
        contracts,
        subscribers,
        transports: manager.getTransports().map((transport) => ({
            name: transport.name,
            type: transport.type,
            capabilities: transport.capabilities,
            connected: transport.connected,
        })),
    };
}

function buildMcp(workdir: string): ProjectManifest["mcp"] {
    const registry = getMcpServerRegistry();
    const exposeDestructive = RaitonConfig.get("mcp")?.exposeDestructive ?? false;
    const output: ProjectManifest["mcp"] = [];

    for (const entry of registry.values()) {
        const serverFile =
            Injection.getArtifactPath(entry.construct?.name ?? entry.name) ??
            Injection.getArtifactPath(entry.name) ??
            "";
        const tools = entry.metadata.tools.map((tool) => {
            const annotations = (tool as any).annotations ?? {};
            const destructive = annotations.destructiveHint === true;
            return {
                name: tool.name,
                description: tool.description,
                file: serverFile ? relative(workdir, serverFile) : "",
                line: routeLine(serverFile, tool.propertyKey),
                inputSchema: (tool as any).inputSchema
                    ? contractToJsonSchema((tool as any).inputSchema)
                    : argumentsToSchema(tool.arguments),
                outputSchema: (tool as any).outputSchema ? contractToJsonSchema((tool as any).outputSchema) : undefined,
                annotations,
                exposed: !destructive || exposeDestructive || (entry.metadata as any).exposeDestructive === true,
            };
        });

        output.push({
            server: entry.name,
            path: entry.path,
            version: entry.version,
            description: entry.description,
            tools,
            prompts: entry.metadata.prompts.map((prompt) => ({ name: prompt.name, description: prompt.description })),
            resources: [
                ...entry.metadata.resources.map((resource) => ({
                    uri: resource.uri,
                    name: resource.name,
                    mimeType: resource.mimeType,
                })),
                ...entry.metadata.resourceTemplates.map((resource) => ({
                    uriTemplate: resource.uri,
                    name: resource.name,
                    mimeType: resource.mimeType,
                })),
            ],
        });
    }

    return output;
}

function argumentsToSchema(args: any[]) {
    const properties: Record<string, any> = {};
    const required: string[] = [];
    for (const arg of args) {
        const schema = arg.schema ? { ...arg.schema } : { type: "string" };
        if (arg.description) schema.description = arg.description;
        properties[arg.name] = schema;
        if (arg.required) required.push(arg.name);
    }
    return {
        type: "object",
        properties,
        ...(required.length ? { required } : {}),
    };
}

function buildAuth(workdir: string): ProjectManifest["auth"] {
    const config = RaitonConfig.get("auth");
    const router = (RaitonThread.current?.application as any)?.root?.router;
    const routes: NonNullable<ProjectManifest["auth"]>["routes"] = [];

    for (const route of router?.getRoutes?.() ?? []) {
        const policy = (route.handler as any)?._raitonAuth;
        if (!policy) continue;
        const meta = (route.handler as any)?._raitonMeta;
        routes.push({
            method: String(route.method).toUpperCase(),
            path: route.version ? `/${route.version}${route.path}` : route.path,
            ...(meta?.controllerClass?.name ? { controller: meta.controllerClass.name } : {}),
            ...(meta?.routeMeta?.propertyKey ? { handler: String(meta.routeMeta.propertyKey) } : {}),
            strategies: policy.strategies ?? [],
            ...(policy.roles ? { roles: policy.roles } : {}),
            ...(policy.scopes ? { scopes: policy.scopes } : {}),
            ...(policy.public ? { public: true } : {}),
        });
    }

    const env = new Set<string>();
    for (const definition of Object.values(config?.strategies ?? {})) {
        if (definition.secretEnv) env.add(definition.secretEnv);
        if (definition.jwksUrlEnv) env.add(definition.jwksUrlEnv);
        if (definition.clientIdEnv) env.add(definition.clientIdEnv);
        if (definition.clientSecretEnv) env.add(definition.clientSecretEnv);
    }
    if (config?.session?.enabled) {
        env.add(config.session.cookie?.secretEnv ?? "AUTH_SESSION_SECRET");
    }

    return {
        enabled: config?.enabled === true,
        ...(config?.defaultStrategy ? { defaultStrategy: config.defaultStrategy } : {}),
        strategies: AuthRegistry.entries().map((entry) => ({
            name: entry.strategy.name,
            type: entry.strategy.type,
            enabled: entry.enabled,
            order: entry.order,
            ...(entry.file ? { file: relative(workdir, entry.file) } : {}),
        })),
        routes,
        schemes: buildSecuritySchemes(config ?? {}),
        env: [...env].sort(),
        capabilities: AUTH_CAPABILITIES,
    };
}

function buildGraphql(): ProjectManifest["graphql"] {
    const config = RaitonConfig.get("graphql");
    const operations = GraphQLRegistry.operations().map((operation) => ({
        name: operation.name,
        type: operation.type,
        resolver: operation.resolverName,
        propertyKey: operation.propertyKey,
        args: Object.keys(operation.args ?? {}),
        roles: operation.roles ?? [],
        scopes: operation.scopes ?? [],
    }));
    return {
        enabled: config?.enabled === true,
        ...(config?.path ? { path: config.path } : {}),
        sdl: GraphQLRegistry.sdl(),
        hash: GraphQLRegistry.hash(),
        operations,
        resolvers: GraphQLRegistry.resolvers().map((resolver) => resolver.name),
        capabilities: GRAPHQL_CAPABILITIES,
        ...(config?.subscriptions ? { subscriptions: config.subscriptions } : {}),
    };
}

function buildQueues(): ProjectManifest["queues"] {
    const config = RaitonConfig.get("bull");
    const env: string[] = [];
    if (config?.connection?.urlEnv) env.push(config.connection.urlEnv);
    else if (config?.enabled) env.push("REDIS_URL");
    return {
        enabled: config?.enabled === true,
        queues: QueueRegistry.queueConfigs(),
        processors: QueueRegistry.processors().map((processor) => ({
            name: processor.name,
            queue: processor.queue,
            jobs: processor.metadata.processes.map((process) => process.name),
            events: processor.metadata.events.map((event) => event.event),
        })),
        backend: config?.connection?.url || config?.connection?.urlEnv ? "bullmq" : "memory",
        env: [...new Set(env)].sort(),
        capabilities: QUEUE_CAPABILITIES,
    };
}

function buildCqrs(): ProjectManifest["cqrs"] {
    const config = RaitonConfig.get("cqrs");
    const handlers = CqrsRegistry.handlers().map((registration) => ({
        kind: registration.kind,
        name: registration.name,
        version: registration.version,
        handler: registration.construct.name,
        method: registration.propertyKey,
        ...(registration.options?.roles ? { roles: registration.options.roles } : {}),
        ...(registration.options?.scopes ? { scopes: registration.options.scopes } : {}),
    }));
    const versions: Record<string, number[]> = {};
    for (const contract of CqrsRegistry.contracts()) {
        versions[contract.key] = CqrsRegistry.versions(contract.kind, contract.name);
    }
    return {
        enabled: config?.enabled === true,
        commands: handlers.filter((handler) => handler.kind === "command"),
        queries: handlers.filter((handler) => handler.kind === "query"),
        versions,
        capabilities: CQRS_CAPABILITIES,
    };
}

function buildHooks(workdir: string): ProjectManifest["hooks"] {
    const application: any = RaitonThread.current?.application;
    const hooks: any = application?.root?.hooks;
    const registry: any = application?.artifactHooks;

    const lifecycle = (hooks?.entries?.() ?? []).map((entry: any) => ({
        phase: String(entry.phase),
        priority: Number(entry.priority ?? 0),
        order: Number(entry.order ?? 0),
        ...(entry.origin ? { origin: entry.origin } : {}),
        ...(entry.name ? { name: entry.name } : {}),
    }));

    const artifacts = (registry?.manifest?.() ?? []).map((entry: any) => ({
        ...entry,
        ...(entry.file ? { file: relative(workdir, entry.file) } : {}),
    }));

    const diagnostics = (registry?.diagnosticsList?.() ?? []).map((diagnostic: any) => ({
        ...diagnostic,
        ...(diagnostic.location ? { location: relative(workdir, diagnostic.location) } : {}),
    }));

    return {
        lifecycle,
        artifacts,
        diagnostics,
        capabilities: {
            lifecycle: ["onRequest", "preParsing", "preHandler", "onSend", "onResponse", "onError"],
            artifactPhases: ["before", "after", "around", "error"],
            asyncLocalStorage: hasAsyncLocalStorage(),
        },
    };
}

function buildConfig(): Record<string, string> {
    const output: Record<string, string> = {};
    for (const [key, value] of RaitonConfig.current.entries()) {
        if (value === undefined) continue;
        output[key] = describeType(value);
    }
    return output;
}

function describeUnresolvedEntry(entry: unknown): string {
    if (typeof entry === "string") return entry;
    if (typeof entry === "function") return entry.name || "anonymous function";
    if (entry && typeof entry === "object") {
        const key = ["middleware", "hook", "plugin"].find((name) => name in (entry as any));
        if (key) return `${key}(${(entry as any)[key]?.name ?? "anonymous"})`;
        return (
            Object.keys(entry as object)
                .slice(0, 6)
                .join(",") || "object"
        );
    }
    return String(entry);
}

function buildBridge(workdir: string): BridgeManifestSection | undefined {
    const state = BridgeLoader.state;
    if (!state.loaded && !state.sourceFile && !state.missing) return undefined;

    return {
        file: state.sourceFile ? relative(workdir, state.sourceFile) : null,
        loaded: state.loaded,
        packages: state.packages,
        artifacts: state.artifacts.map((artifact) => ({
            name: artifact.name,
            kind: artifact.kind,
            origin: "bridge",
            ...(artifact.package ? { package: artifact.package } : {}),
            ...(artifact.module ? { module: artifact.module } : {}),
            ...(artifact.file ? { file: relative(workdir, artifact.file) } : {}),
        })),
        unresolved: state.unresolved.map((item) => ({
            entry: describeUnresolvedEntry(item.entry),
            reason: item.reason,
            ...(item.code ? { code: item.code } : {}),
            ...(item.package ? { package: item.package } : {}),
            ...(item.module ? { module: item.module } : {}),
            ...(item.file ? { file: relative(workdir, item.file) } : {}),
        })),
        ...(state.diagnostics.length
            ? {
                  diagnostics: state.diagnostics.map((diagnostic) => ({
                      ...diagnostic,
                      ...(diagnostic.location ? { location: relative(workdir, diagnostic.location) } : {}),
                  })),
              }
            : {}),
    };
}

/**
 * Generate the machine-readable project inventory. This function is never
 * called on a request hot path: it is used by CLI commands and, in
 * development, by the dev page endpoint.
 */
function buildModules(): ModuleManifest[] {
    return ModuleManager.current.list().map((state) => ({
        name: state.name,
        status: state.status,
        version: state.definition.version,
        description: state.definition.description,
        capabilities: state.capabilities,
        requires: state.definition.requires,
        optionalRequires: state.definition.optionalRequires,
        provides: state.definition.provides,
        error: state.error,
    }));
}

function buildAgents(): AgentManifest[] {
    return AgentRegistry.list().map((agent) => ({
        name: agent.name,
        description: agent.description,
        model: agent.model,
        provider: agent.provider,
        maxSteps: agent.maxSteps,
        tools: (agent.tools ?? []).map((tool) => (typeof tool === "string" ? tool : tool.name)),
        guardrails: (agent.guardrails ?? []).map((guardrail) => guardrail.name),
    }));
}

function buildPqc(): PqcManifest {
    const config = RaitonConfig.get("pqc");
    if (!config?.enabled) {
        return { enabled: false, schemes: [], signatures: [], keys: [] };
    }
    if (PqcRuntime.has()) {
        return PqcRuntime.get().manifest();
    }
    const error = PqcRuntime.error();
    return {
        enabled: true,
        provider: String(config.provider ?? "auto"),
        schemes: [config.defaultScheme ?? "hybrid-x25519-ml-kem-768"],
        signatures: [config.defaultSignature ?? "ml-dsa-65"],
        enforceHybrid: config.enforceHybrid === true,
        allowLegacyDecrypt: config.allowLegacyDecrypt === true,
        defaultScheme: config.defaultScheme ?? "hybrid-x25519-ml-kem-768",
        defaultSignature: config.defaultSignature ?? "ml-dsa-65",
        keys: [],
        ...(error ? { error: { code: error.code, message: error.message } } : {}),
    };
}

function buildKits(): KitManifest[] {
    return KitRegistry.list().map((kit) => ({
        name: kit.name,
        version: kit.version,
        description: kit.description,
        requires: kit.requires ?? [],
        resources: kit.resources?.length ?? 0,
        compliance: kit.compliance ?? [],
    }));
}

export function generateManifest(options: GenerateManifestOptions = {}): ProjectManifest {
    const workdir = options.workdir ?? process.cwd();

    if (!options.refresh && cachedManifest && cachedWorkdir === workdir) {
        return cachedManifest;
    }

    const runtime = (RaitonThread.current as any)?.runtime?.type ?? "unknown";
    const capabilities = detectRuntimeCapabilities();
    const buildOptions = RaitonConfig.get("build");
    const runtimeCapabilities = {
        name: capabilities.name,
        version: capabilities.version,
        bun15: capabilities.bun15,
        supported: capabilities.supported,
        tools: { ...capabilities.tools },
        apis: { ...capabilities.apis },
        limitations: [...capabilities.limitations],
        ...(buildOptions
            ? {
                  build: {
                      backend: buildOptions.backend ?? "esbuild",
                      aot: buildOptions.aot === true,
                      trim: buildOptions.trim === true,
                      ...(buildOptions.outfile ? { outfile: buildOptions.outfile } : {}),
                  },
              }
            : {}),
    };
    const sourceRoot = RaitonConfig.get("rootDir") || "./";
    const entry = path.join(sourceRoot, "main.ts").split(path.sep).join("/");
    const bridge = buildBridge(workdir);

    const manifest: ProjectManifest = {
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        generatedAt: new Date().toISOString(),
        framework: {
            name: Raiton.identifier,
            version: pkg.version,
        },
        runtime: String(runtime),
        runtimeCapabilities,
        project: {
            rootDir: sourceRoot,
            entry,
            ...(RaitonConfig.source ? { configFile: relative(workdir, RaitonConfig.source) } : {}),
        },
        routes: buildRoutes(workdir),
        injection: buildInjection(),
        artifacts: buildArtifacts(workdir),
        config: buildConfig(),
        env: buildEnv(workdir),
        mcp: buildMcp(workdir),
        events: buildEvents(workdir),
        auth: buildAuth(workdir),
        graphql: buildGraphql(),
        queues: buildQueues(),
        cqrs: buildCqrs(),
        hooks: buildHooks(workdir),
        modules: buildModules(),
        agents: buildAgents(),
        kits: buildKits(),
        pqc: buildPqc(),
        ...(bridge ? { bridge } : {}),
    };

    cachedManifest = manifest;
    cachedWorkdir = workdir;
    return manifest;
}

export function writeManifest(filename: string, manifest: ProjectManifest): void {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, JSON.stringify(manifest, null, 2) + "\n", "utf-8");
}
