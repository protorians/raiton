import { t } from "../contracts/typebox.ts";
import { Value } from "@sinclair/typebox/value";

export const MANIFEST_SCHEMA_VERSION = "1.0.0";
export const SUPPORTED_MANIFEST_SCHEMA_VERSIONS = new Set([MANIFEST_SCHEMA_VERSION]);

const SchemaRecord = t.record(t.string(), t.any());

export const RouteExampleSchema = t.object({
    name: t.string(),
    body: t.optional(t.any()),
    params: t.optional(SchemaRecord),
    query: t.optional(SchemaRecord),
    headers: t.optional(SchemaRecord),
    expectedStatus: t.optional(t.number()),
});

export const RouteErrorSchema = t.object({
    code: t.string(),
    status: t.number(),
    description: t.optional(t.string()),
});

export const RouteManifestSchema = t.object(
    {
        method: t.string(),
        path: t.string(),
        version: t.optional(t.string()),
        controller: t.string(),
        handler: t.string(),
        file: t.string(),
        line: t.number(),
        origin: t.optional(t.union([t.literal("scan"), t.literal("bridge")])),
        package: t.optional(t.string()),
        module: t.optional(t.string()),
        input: t.optional(t.string()),
        output: t.optional(t.string()),
        inputSchema: t.optional(SchemaRecord),
        outputSchema: t.optional(SchemaRecord),
        querySchema: t.optional(SchemaRecord),
        paramsSchema: t.optional(SchemaRecord),
        headersSchema: t.optional(SchemaRecord),
        examples: t.optional(t.array(RouteExampleSchema)),
        errors: t.optional(t.array(RouteErrorSchema)),
    },
    { additionalProperties: true },
);

export const McpToolManifestSchema = t.object({
    name: t.string(),
    description: t.optional(t.string()),
    file: t.optional(t.string()),
    line: t.optional(t.number()),
    inputSchema: t.optional(SchemaRecord),
    outputSchema: t.optional(SchemaRecord),
    annotations: t.optional(
        t.object({
            readOnlyHint: t.optional(t.boolean()),
            destructiveHint: t.optional(t.boolean()),
            idempotentHint: t.optional(t.boolean()),
            openWorldHint: t.optional(t.boolean()),
        }),
    ),
    exposed: t.boolean(),
});

export const McpServerManifestSchema = t.object({
    server: t.string(),
    path: t.string(),
    version: t.optional(t.string()),
    description: t.optional(t.string()),
    tools: t.array(McpToolManifestSchema),
    prompts: t.optional(t.array(t.any())),
    resources: t.optional(t.array(t.any())),
});

export const BridgeArtifactManifestSchema = t.object({
    name: t.string(),
    kind: t.string(),
    origin: t.union([t.literal("scan"), t.literal("bridge")]),
    package: t.optional(t.string()),
    module: t.optional(t.string()),
    file: t.optional(t.string()),
});

export const BridgeDiagnosticManifestSchema = t.object(
    {
        code: t.string(),
        severity: t.union([t.literal("error"), t.literal("warning"), t.literal("info")]),
        message: t.string(),
        action: t.string(),
        docsUrl: t.string(),
        location: t.optional(t.string()),
        entry: t.optional(t.string()),
        module: t.optional(t.string()),
        package: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const BridgeUnresolvedManifestSchema = t.object({
    entry: t.string(),
    reason: t.string(),
    code: t.optional(t.string()),
    package: t.optional(t.string()),
    module: t.optional(t.string()),
    file: t.optional(t.string()),
});

export const BridgeManifestSchema = t.object({
    file: t.union([t.string(), t.null()]),
    loaded: t.boolean(),
    packages: t.array(t.string()),
    artifacts: t.array(BridgeArtifactManifestSchema),
    unresolved: t.array(BridgeUnresolvedManifestSchema),
    diagnostics: t.optional(t.array(BridgeDiagnosticManifestSchema)),
});

export const EventContractManifestSchema = t.object(
    {
        name: t.string(),
        version: t.number(),
        description: t.optional(t.string()),
        payloadSchema: t.optional(SchemaRecord),
        metadataSchema: t.optional(SchemaRecord),
        examples: t.optional(t.array(t.any())),
        file: t.optional(t.string()),
        line: t.optional(t.number()),
        origin: t.optional(t.union([t.literal("scan"), t.literal("bridge")])),
        package: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const EventSubscriberManifestSchema = t.object(
    {
        name: t.string(),
        events: t.array(t.string()),
        transport: t.string(),
        queue: t.string(),
        group: t.optional(t.string()),
        concurrency: t.number(),
        retries: t.number(),
        dlq: t.boolean(),
        idempotency: t.boolean(),
        enabled: t.optional(t.boolean()),
        status: t.optional(t.string()),
        file: t.optional(t.string()),
        line: t.optional(t.number()),
        origin: t.optional(t.union([t.literal("scan"), t.literal("bridge")])),
        package: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const EventTransportManifestSchema = t.object(
    {
        name: t.string(),
        type: t.string(),
        capabilities: t.object(
            {
                fanout: t.boolean(),
                consumerGroups: t.boolean(),
                ordering: t.string(),
                delay: t.boolean(),
                replay: t.boolean(),
                deadLetter: t.boolean(),
                maxBatch: t.optional(t.number()),
            },
            { additionalProperties: true },
        ),
        connected: t.optional(t.boolean()),
    },
    { additionalProperties: true },
);

export const EventsManifestSchema = t.object(
    {
        contracts: t.array(EventContractManifestSchema),
        subscribers: t.array(EventSubscriberManifestSchema),
        transports: t.array(EventTransportManifestSchema),
    },
    { additionalProperties: true },
);

export const AuthStrategyManifestSchema = t.object(
    {
        name: t.string(),
        type: t.string(),
        enabled: t.boolean(),
        order: t.optional(t.number()),
        file: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const AuthRouteManifestSchema = t.object(
    {
        method: t.string(),
        path: t.string(),
        controller: t.optional(t.string()),
        handler: t.optional(t.string()),
        strategies: t.array(t.string()),
        roles: t.optional(t.array(t.string())),
        scopes: t.optional(t.array(t.string())),
        public: t.optional(t.boolean()),
    },
    { additionalProperties: true },
);

export const AuthManifestSchema = t.object(
    {
        enabled: t.boolean(),
        defaultStrategy: t.optional(t.string()),
        strategies: t.array(AuthStrategyManifestSchema),
        routes: t.array(AuthRouteManifestSchema),
        schemes: t.record(t.string(), t.any()),
        env: t.array(t.string()),
    },
    { additionalProperties: true },
);

export const GraphQLOperationManifestSchema = t.object(
    {
        name: t.string(),
        type: t.string(),
        resolver: t.string(),
        propertyKey: t.string(),
        args: t.array(t.string()),
        roles: t.optional(t.array(t.string())),
        scopes: t.optional(t.array(t.string())),
    },
    { additionalProperties: true },
);

export const GraphQLManifestSchema = t.object(
    {
        enabled: t.boolean(),
        path: t.optional(t.string()),
        sdl: t.string(),
        hash: t.string(),
        operations: t.array(GraphQLOperationManifestSchema),
        resolvers: t.array(t.string()),
        subscriptions: t.optional(t.any()),
    },
    { additionalProperties: true },
);

export const QueueProcessorManifestSchema = t.object(
    {
        name: t.string(),
        queue: t.string(),
        jobs: t.array(t.string()),
        events: t.optional(t.array(t.string())),
    },
    { additionalProperties: true },
);

export const QueuesManifestSchema = t.object(
    {
        enabled: t.boolean(),
        queues: t.record(t.string(), t.any()),
        processors: t.array(QueueProcessorManifestSchema),
        backend: t.optional(t.string()),
        env: t.array(t.string()),
    },
    { additionalProperties: true },
);

export const CqrsHandlerManifestSchema = t.object(
    {
        kind: t.string(),
        name: t.string(),
        version: t.number(),
        handler: t.string(),
        method: t.string(),
        roles: t.optional(t.array(t.string())),
        scopes: t.optional(t.array(t.string())),
    },
    { additionalProperties: true },
);

export const CqrsManifestSchema = t.object(
    {
        enabled: t.boolean(),
        commands: t.array(CqrsHandlerManifestSchema),
        queries: t.array(CqrsHandlerManifestSchema),
        versions: t.record(t.string(), t.array(t.number())),
    },
    { additionalProperties: true },
);

export const LifecycleHookManifestSchema = t.object(
    {
        phase: t.string(),
        priority: t.number(),
        order: t.number(),
        origin: t.optional(t.union([t.literal("scan"), t.literal("bridge"), t.literal("package")])),
        name: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const ArtifactHookManifestSchema = t.object(
    {
        hook: t.string(),
        target: t.string(),
        method: t.string(),
        phase: t.string(),
        priority: t.number(),
        exceptionPolicy: t.union([t.literal("propagate"), t.literal("ignore")]),
        origin: t.union([t.literal("scan"), t.literal("bridge"), t.literal("package")]),
        file: t.optional(t.string()),
        package: t.optional(t.string()),
        module: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const HookDiagnosticManifestSchema = t.object(
    {
        code: t.string(),
        severity: t.union([t.literal("error"), t.literal("warning"), t.literal("info")]),
        message: t.string(),
        action: t.string(),
        docsUrl: t.string(),
        target: t.optional(t.string()),
        method: t.optional(t.string()),
        phase: t.optional(t.string()),
        origin: t.optional(t.union([t.literal("scan"), t.literal("bridge"), t.literal("package")])),
        location: t.optional(t.string()),
    },
    { additionalProperties: true },
);

export const HooksManifestSchema = t.object(
    {
        lifecycle: t.array(LifecycleHookManifestSchema),
        artifacts: t.array(ArtifactHookManifestSchema),
        diagnostics: t.array(HookDiagnosticManifestSchema),
        capabilities: t.object(
            {
                lifecycle: t.array(t.string()),
                artifactPhases: t.array(t.string()),
                asyncLocalStorage: t.boolean(),
            },
            { additionalProperties: true },
        ),
    },
    { additionalProperties: true },
);

export const PqcKeyManifestSchema = t.object(
    {
        id: t.string(),
        version: t.number(),
        usage: t.string(),
        algorithm: t.string(),
        status: t.string(),
        createdAt: t.string(),
        hasPublicKey: t.boolean(),
    },
    { additionalProperties: true },
);

export const PqcManifestSchema = t.object(
    {
        enabled: t.boolean(),
        provider: t.optional(t.string()),
        providerVersion: t.optional(t.string()),
        schemes: t.array(t.string()),
        signatures: t.array(t.string()),
        enforceHybrid: t.optional(t.boolean()),
        allowLegacyDecrypt: t.optional(t.boolean()),
        defaultScheme: t.optional(t.string()),
        defaultSignature: t.optional(t.string()),
        keys: t.array(PqcKeyManifestSchema),
        error: t.optional(t.object({ code: t.string(), message: t.string() })),
    },
    { additionalProperties: true },
);

export const ProjectManifestSchema = t.object(
    {
        schemaVersion: t.string(),
        generatedAt: t.string(),
        framework: t.object({
            name: t.string(),
            version: t.string(),
        }),
        runtime: t.string(),
        runtimeCapabilities: t.optional(
            t.object(
                {
                    name: t.string(),
                    version: t.string(),
                    bun15: t.boolean(),
                    supported: t.boolean(),
                    tools: t.record(t.string(), t.boolean()),
                    apis: t.record(t.string(), t.boolean()),
                    limitations: t.array(t.string()),
                    build: t.optional(
                        t.object(
                            {
                                backend: t.string(),
                                aot: t.boolean(),
                                trim: t.boolean(),
                                outfile: t.optional(t.string()),
                            },
                            { additionalProperties: true },
                        ),
                    ),
                },
                { additionalProperties: true },
            ),
        ),
        project: t.object({
            rootDir: t.string(),
            entry: t.string(),
            configFile: t.optional(t.string()),
        }),
        routes: t.array(RouteManifestSchema),
        injection: t.record(t.string(), t.array(t.string())),
        artifacts: t.array(t.string()),
        config: t.record(t.string(), t.string()),
        env: t.array(t.string()),
        mcp: t.array(McpServerManifestSchema),
        bridge: t.optional(BridgeManifestSchema),
        events: t.optional(EventsManifestSchema),
        auth: t.optional(AuthManifestSchema),
        graphql: t.optional(GraphQLManifestSchema),
        queues: t.optional(QueuesManifestSchema),
        cqrs: t.optional(CqrsManifestSchema),
        hooks: t.optional(HooksManifestSchema),
        pqc: t.optional(PqcManifestSchema),
        modules: t.optional(
            t.array(
                t.object(
                    {
                        name: t.string(),
                        status: t.string(),
                        version: t.optional(t.string()),
                        description: t.optional(t.string()),
                        capabilities: t.array(t.string()),
                        requires: t.optional(t.array(t.string())),
                        optionalRequires: t.optional(t.array(t.string())),
                        provides: t.optional(t.array(t.string())),
                        error: t.optional(t.string()),
                    },
                    { additionalProperties: true },
                ),
            ),
        ),
        agents: t.optional(
            t.array(
                t.object(
                    {
                        name: t.string(),
                        description: t.optional(t.string()),
                        model: t.optional(t.string()),
                        provider: t.optional(t.string()),
                        maxSteps: t.optional(t.number()),
                        tools: t.array(t.string()),
                        guardrails: t.array(t.string()),
                    },
                    { additionalProperties: true },
                ),
            ),
        ),
        kits: t.optional(
            t.array(
                t.object(
                    {
                        name: t.string(),
                        version: t.optional(t.string()),
                        description: t.optional(t.string()),
                        requires: t.array(t.string()),
                        resources: t.number(),
                        compliance: t.array(t.string()),
                    },
                    { additionalProperties: true },
                ),
            ),
        ),
    },
    { additionalProperties: true },
);

export interface McpToolAnnotationsManifest {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
}

export interface McpToolManifest {
    name: string;
    description?: string;
    file?: string;
    line?: number;
    inputSchema?: Record<string, any>;
    outputSchema?: Record<string, any>;
    annotations?: McpToolAnnotationsManifest;
    exposed: boolean;
}

export interface McpServerManifest {
    server: string;
    path: string;
    version?: string;
    description?: string;
    tools: McpToolManifest[];
    prompts?: Array<Record<string, any>>;
    resources?: Array<Record<string, any>>;
}

export interface ManifestRouteExample {
    name: string;
    body?: any;
    params?: Record<string, any>;
    query?: Record<string, any>;
    headers?: Record<string, any>;
    expectedStatus?: number;
}

export interface ManifestRouteError {
    code: string;
    status: number;
    description?: string;
}

export interface ProjectRouteManifest {
    method: string;
    path: string;
    version?: string;
    controller: string;
    handler: string;
    file: string;
    line: number;
    origin?: "scan" | "bridge";
    package?: string;
    module?: string;
    input?: string;
    output?: string;
    inputSchema?: Record<string, any>;
    outputSchema?: Record<string, any>;
    querySchema?: Record<string, any>;
    paramsSchema?: Record<string, any>;
    headersSchema?: Record<string, any>;
    examples?: ManifestRouteExample[];
    errors?: ManifestRouteError[];
}

export interface EventContractManifest {
    name: string;
    version: number;
    description?: string;
    payloadSchema?: Record<string, any>;
    metadataSchema?: Record<string, any>;
    examples?: Array<{ name: string; payload: any }>;
    file?: string;
    line?: number;
    origin?: "scan" | "bridge";
    package?: string;
}

export interface EventSubscriberManifest {
    name: string;
    events: string[];
    transport: string;
    queue: string;
    group?: string;
    concurrency: number;
    retries: number;
    dlq: boolean;
    idempotency: boolean;
    enabled?: boolean;
    status?: string;
    file?: string;
    line?: number;
    origin?: "scan" | "bridge";
    package?: string;
}

export interface EventTransportManifest {
    name: string;
    type: string;
    connected?: boolean;
    capabilities: {
        fanout: boolean;
        consumerGroups: boolean;
        ordering: string;
        delay: boolean;
        replay: boolean;
        deadLetter: boolean;
        maxBatch?: number;
    };
}

export interface EventsManifest {
    contracts: EventContractManifest[];
    subscribers: EventSubscriberManifest[];
    transports: EventTransportManifest[];
}

export interface AuthManifest {
    enabled: boolean;
    defaultStrategy?: string;
    strategies: Array<{ name: string; type: string; enabled: boolean; order?: number; file?: string }>;
    routes: Array<{
        method: string;
        path: string;
        controller?: string;
        handler?: string;
        strategies: string[];
        roles?: string[];
        scopes?: string[];
        public?: boolean;
    }>;
    schemes: Record<string, any>;
    env: string[];
    capabilities?: Record<string, boolean>;
}

export interface GraphQLManifest {
    enabled: boolean;
    path?: string;
    sdl: string;
    hash: string;
    operations: Array<{
        name: string;
        type: string;
        resolver: string;
        propertyKey: string;
        args: string[];
        roles?: string[];
        scopes?: string[];
    }>;
    resolvers: string[];
    subscriptions?: any;
    capabilities?: Record<string, boolean>;
}

export interface QueuesManifest {
    enabled: boolean;
    queues: Record<string, any>;
    processors: Array<{ name: string; queue: string; jobs: string[]; events?: string[] }>;
    backend?: string;
    env: string[];
    capabilities?: Record<string, boolean>;
}

export interface CqrsHandlerManifest {
    kind: string;
    name: string;
    version: number;
    handler: string;
    method: string;
    roles?: string[];
    scopes?: string[];
}

export interface CqrsManifest {
    enabled: boolean;
    commands: CqrsHandlerManifest[];
    queries: CqrsHandlerManifest[];
    versions: Record<string, number[]>;
    capabilities?: Record<string, boolean>;
}

export interface PqcManifest {
    enabled: boolean;
    provider?: string;
    providerVersion?: string;
    schemes: string[];
    signatures: string[];
    enforceHybrid?: boolean;
    allowLegacyDecrypt?: boolean;
    defaultScheme?: string;
    defaultSignature?: string;
    keys: Array<{
        id: string;
        version: number;
        usage: string;
        algorithm: string;
        status: string;
        createdAt: string;
        hasPublicKey: boolean;
    }>;
    error?: { code: string; message: string };
}

export interface ProjectManifest {
    schemaVersion: string;
    generatedAt: string;
    framework: { name: string; version: string };
    runtime: string;
    runtimeCapabilities?: {
        name: string;
        version: string;
        bun15: boolean;
        supported: boolean;
        tools: Record<string, boolean>;
        apis: Record<string, boolean>;
        limitations: string[];
        build?: { backend: string; aot: boolean; trim: boolean; outfile?: string };
    };
    project: { rootDir: string; entry: string; configFile?: string };
    routes: ProjectRouteManifest[];
    injection: Record<string, string[]>;
    artifacts: string[];
    config: Record<string, string>;
    env: string[];
    mcp: McpServerManifest[];
    bridge?: {
        file: string | null;
        loaded: boolean;
        packages: string[];
        artifacts: Array<{
            name: string;
            kind: string;
            origin: "scan" | "bridge";
            package?: string;
            module?: string;
            file?: string;
        }>;
        unresolved: Array<{
            entry: string;
            reason: string;
            code?: string;
            package?: string;
            module?: string;
            file?: string;
        }>;
        diagnostics?: Array<{
            code: string;
            severity: "error" | "warning" | "info";
            message: string;
            action: string;
            docsUrl: string;
            location?: string;
            entry?: string;
            module?: string;
            package?: string;
        }>;
    };
    events?: EventsManifest;
    auth?: AuthManifest;
    graphql?: GraphQLManifest;
    queues?: QueuesManifest;
    cqrs?: CqrsManifest;
    hooks?: HooksManifest;
    pqc?: PqcManifest;
    modules?: ModuleManifest[];
    agents?: AgentManifest[];
    kits?: KitManifest[];
}

export interface ModuleManifest {
    name: string;
    status: string;
    version?: string;
    description?: string;
    capabilities: string[];
    requires?: string[];
    optionalRequires?: string[];
    provides?: string[];
    error?: string;
}

export interface AgentManifest {
    name: string;
    description?: string;
    model?: string;
    provider?: string;
    maxSteps?: number;
    tools: string[];
    guardrails: string[];
}

export interface KitManifest {
    name: string;
    version?: string;
    description?: string;
    requires: string[];
    resources: number;
    compliance: string[];
}

export interface LifecycleHookManifest {
    phase: string;
    priority: number;
    order: number;
    origin?: "scan" | "bridge" | "package";
    name?: string;
}

export interface ArtifactHookManifest {
    hook: string;
    target: string;
    method: string;
    phase: string;
    priority: number;
    exceptionPolicy: "propagate" | "ignore";
    origin: "scan" | "bridge" | "package";
    file?: string;
    package?: string;
    module?: string;
}

export interface HookDiagnosticManifest {
    code: string;
    severity: "error" | "warning" | "info";
    message: string;
    action: string;
    docsUrl: string;
    target?: string;
    method?: string;
    phase?: string;
    origin?: "scan" | "bridge" | "package";
    location?: string;
}

export interface HooksManifest {
    lifecycle: LifecycleHookManifest[];
    artifacts: ArtifactHookManifest[];
    diagnostics: HookDiagnosticManifest[];
    capabilities: {
        lifecycle: string[];
        artifactPhases: string[];
        asyncLocalStorage: boolean;
    };
}

export interface ManifestValidationResult {
    valid: boolean;
    errors: Array<{ path: string; message: string }>;
}

/**
 * Validate a manifest against the published, versioned schema.
 */
export function validateManifest(manifest: unknown): ManifestValidationResult {
    if (!Value.Check(ProjectManifestSchema, manifest)) {
        return {
            valid: false,
            errors: [...Value.Errors(ProjectManifestSchema, manifest)].map((error) => ({
                path: error.path,
                message: error.message,
            })),
        };
    }
    const version = (manifest as any)?.schemaVersion;
    if (!SUPPORTED_MANIFEST_SCHEMA_VERSIONS.has(version)) {
        return {
            valid: false,
            errors: [
                {
                    path: "/schemaVersion",
                    message: `Unsupported manifest schema version: ${version}. Supported: ${[...SUPPORTED_MANIFEST_SCHEMA_VERSIONS].join(", ")}.`,
                },
            ],
        };
    }
    return { valid: true, errors: [] };
}

export function manifestJsonSchema(): Record<string, any> {
    return JSON.parse(JSON.stringify(ProjectManifestSchema));
}
