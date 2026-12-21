/**
 * AI gateway contracts.
 *
 * The framework does not ship a provider implementation. It ships the stable
 * contracts, registry and usage accounting that every `@raiton/ai`-style
 * provider module can implement.
 */

export type AiRole = "system" | "user" | "assistant" | "tool";

export interface AiMessage {
    role: AiRole;
    content: string;
    name?: string;
    toolCallId?: string;
}

export interface AiToolCall {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
}

export interface AiToolDefinition {
    name: string;
    description?: string;
    inputSchema?: unknown;
    outputSchema?: unknown;
    scopes?: string[];
    destructive?: boolean;
    execute(input: Record<string, unknown>, context: AiToolContext): unknown | Promise<unknown>;
}

export interface AiToolContext {
    runId: string;
    agent?: string;
    principal?: unknown;
    signal?: AbortSignal;
    metadata?: Record<string, unknown>;
}

export interface AiUsage {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    cost?: number;
    currency?: string;
}

export interface AiModelInfo {
    id: string;
    provider: string;
    capabilities?: Array<"chat" | "embedding" | "image" | "audio" | "rerank">;
    contextWindow?: number;
    metadata?: Record<string, unknown>;
}

export interface AiChatRequest {
    model?: string;
    messages: AiMessage[];
    tools?: AiToolDefinition[];
    temperature?: number;
    maxTokens?: number;
    stream?: boolean;
    metadata?: Record<string, unknown>;
}

export interface AiChatResponse {
    id?: string;
    model: string;
    message: AiMessage;
    toolCalls?: AiToolCall[];
    usage?: AiUsage;
    finishReason?: "stop" | "length" | "tool-calls" | "content-filter" | "error" | string;
    raw?: unknown;
}

export interface AiEmbeddingRequest {
    model?: string;
    input: string | string[];
    metadata?: Record<string, unknown>;
}

export interface AiEmbeddingResponse {
    model: string;
    embeddings: number[][];
    usage?: AiUsage;
    raw?: unknown;
}

export interface AiStreamChunk {
    id?: string;
    model?: string;
    delta?: string;
    toolCall?: AiToolCall;
    usage?: AiUsage;
    done?: boolean;
    raw?: unknown;
}

export interface AiProvider {
    readonly name: string;
    chat(request: AiChatRequest, context?: AiProviderContext): Promise<AiChatResponse>;
    embed?(request: AiEmbeddingRequest, context?: AiProviderContext): Promise<AiEmbeddingResponse>;
    stream?(request: AiChatRequest, context?: AiProviderContext): AsyncIterable<AiStreamChunk>;
    models?(): AiModelInfo[] | Promise<AiModelInfo[]>;
    health?():
        | { status: "ok" | "degraded" | "down"; message?: string }
        | Promise<{ status: "ok" | "degraded" | "down"; message?: string }>;
}

export interface AiProviderContext {
    signal?: AbortSignal;
    metadata?: Record<string, unknown>;
}

export interface AiProviderRegistration {
    provider: AiProvider;
    /** Provider names accepted for routing. Defaults to `provider.name`. */
    aliases?: string[];
}

export interface AiUsageRecord {
    runId: string;
    provider: string;
    model?: string;
    agent?: string;
    usage: AiUsage;
    at: string;
    metadata?: Record<string, unknown>;
}

export interface AiUsageStore {
    record(entry: AiUsageRecord): void | Promise<void>;
    total(filter?: { agent?: string; provider?: string; since?: string }): AiUsage | Promise<AiUsage>;
    list(filter?: {
        agent?: string;
        provider?: string;
        since?: string;
        limit?: number;
    }): AiUsageRecord[] | Promise<AiUsageRecord[]>;
}
