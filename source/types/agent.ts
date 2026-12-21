import type {
    AiChatResponse,
    AiMessage,
    AiProvider,
    AiToolContext,
    AiToolDefinition,
    AiUsage,
    AiUsageStore,
} from "./ai.ts";

/**
 * Agent runtime contracts.
 *
 * Agents are first-class artifacts: they can be declared programmatically with
 * `defineAgent()` or with the `@Agent()` decorator, and they run against a
 * provider, a tool registry, optional memory and guardrails.
 */

export interface AgentMemory {
    load(input: {
        agent: AgentDefinition;
        input: string;
        metadata?: Record<string, unknown>;
    }): AiMessage[] | Promise<AiMessage[]>;
    save(input: {
        agent: AgentDefinition;
        runId: string;
        messages: AiMessage[];
        output: string;
        usage: AiUsage;
        metadata?: Record<string, unknown>;
    }): void | Promise<void>;
}

export interface AgentGuardrailContext {
    agent: AgentDefinition;
    runId: string;
    phase: "before-run" | "before-tool" | "after-response";
    input?: string;
    tool?: AiToolDefinition;
    toolInput?: Record<string, unknown>;
    response?: AiChatResponse;
    metadata?: Record<string, unknown>;
}

export interface AgentGuardrailResult {
    allowed: boolean;
    reason?: string;
    /** Replacement input/response when the guardrail rewrites content. */
    value?: unknown;
}

export interface AgentGuardrail {
    readonly name: string;
    check(context: AgentGuardrailContext): AgentGuardrailResult | void | Promise<AgentGuardrailResult | void>;
}

export interface AgentDefinition {
    readonly name: string;
    readonly description?: string;
    readonly instructions?: string;
    readonly model?: string;
    readonly provider?: string;
    readonly tools?: Array<string | AiToolDefinition>;
    readonly maxSteps?: number;
    readonly memory?: AgentMemory;
    readonly guardrails?: AgentGuardrail[];
    readonly metadata?: Record<string, unknown>;
}

export interface AgentRunOptions {
    provider?: string;
    model?: string;
    signal?: AbortSignal;
    metadata?: Record<string, unknown>;
    maxSteps?: number;
    onTrace?: (event: AgentTraceEvent) => void | Promise<void>;
}

export interface AgentStep {
    index: number;
    response: AiChatResponse;
    toolCalls?: Array<{
        call: { id: string; name: string; arguments: Record<string, unknown> };
        result?: unknown;
        error?: string;
        durationMs?: number;
    }>;
}

export interface AgentRunResult {
    runId: string;
    agent: string;
    output: string;
    messages: AiMessage[];
    steps: AgentStep[];
    usage: AiUsage;
    startedAt: string;
    finishedAt: string;
    metadata?: Record<string, unknown>;
}

export type AgentTraceEvent =
    | { type: "run.start"; runId: string; agent: string; input: string }
    | { type: "step.start"; runId: string; index: number }
    | { type: "provider.response"; runId: string; index: number; response: AiChatResponse }
    | { type: "tool.start"; runId: string; index: number; tool: string; input: Record<string, unknown> }
    | { type: "tool.end"; runId: string; index: number; tool: string; result?: unknown; error?: string }
    | { type: "run.end"; runId: string; result: AgentRunResult }
    | { type: "run.error"; runId: string; error: string };

export interface AgentRuntimeOptions {
    provider?: string | AiProvider;
    model?: string;
    store?: AgentStore;
    tools?: AgentToolRegistryLike;
    memory?: AgentMemory;
    guardrails?: AgentGuardrail[];
    maxSteps?: number;
    usageStore?: AiUsageStore;
    onTrace?: (event: AgentTraceEvent) => void | Promise<void>;
}

export interface AgentToolRegistryLike {
    get(name: string): AiToolDefinition | undefined;
    list(): AiToolDefinition[];
}

export interface AgentStore {
    get(name: string): AgentDefinition | undefined;
    list(): AgentDefinition[];
    register(agent: AgentDefinition): AgentDefinition;
    unregister(name: string): boolean;
    clear(): void;
}

export interface AgentToolContext extends AiToolContext {
    agent: string;
}
