import type {
    AgentDefinition,
    AgentGuardrail,
    AgentGuardrailResult,
    AgentRunOptions,
    AgentRunResult,
    AgentRuntimeOptions,
    AgentStep,
    AgentToolRegistryLike,
    AgentTraceEvent,
} from "../../types/agent.ts";
import type {
    AiChatRequest,
    AiChatResponse,
    AiMessage,
    AiToolDefinition,
    AiUsage,
} from "../../types/ai.ts";
import {AiProviderRegistry} from "../ai/provider-registry.ts";
import {addUsage, emptyUsage, MemoryAiUsageStore} from "../ai/usage.ts";
import {AgentError} from "./errors.ts";
import {AgentToolRegistry, AgentTools} from "./tool-registry.ts";
import {AgentRegistry, MemoryAgentStore} from "./store.ts";

function randomId(): string {
    return globalThis.crypto?.randomUUID?.()
        ?? `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function resolveAgent(agent: AgentDefinition | string, store: AgentRegistryLike): AgentDefinition {
    if (typeof agent !== "string") return agent;
    const resolved = store.get(agent);
    if (!resolved) {
        throw new AgentError("AGENT_NOT_FOUND", `Agent "${agent}" was not found`, {agent});
    }
    return resolved;
}

function toolDefinitions(
    agent: AgentDefinition,
    registry: AgentToolRegistry | AgentToolRegistryLike,
): AiToolDefinition[] {
    const output: AiToolDefinition[] = [];
    const seen = new Set<string>();
    for (const entry of agent.tools ?? []) {
        const tool = typeof entry === "string"
            ? (registry as any).get?.(entry)
            : entry;
        if (!tool) {
            throw new AgentError("AGENT_TOOL_NOT_FOUND", `Agent tool "${entry}" was not found`, {tool: String(entry)});
        }
        if (seen.has(tool.name)) continue;
        seen.add(tool.name);
        output.push(tool);
    }
    return output;
}

function blocked(result: AgentGuardrailResult | void, guardrail: AgentGuardrail, phase: string): void {
    if (result && result.allowed === false) {
        throw new AgentError(
            "AGENT_GUARDRAIL_BLOCKED",
            `Guardrail "${guardrail.name}" blocked the agent during ${phase}`,
            {guardrail: guardrail.name, phase, reason: result.reason},
        );
    }
}

function messageOf(response: AiChatResponse): AiMessage {
    return response.message ?? {role: "assistant", content: ""};
}

/**
 * Execute agents against a provider.
 *
 * The runtime is intentionally model-agnostic: provider modules implement the
 * `AiProvider` contract, and tools can come from `@AgentTool()` methods, the
 * global `AgentTools` registry, or any module that registers a tool.
 */
export class AgentRuntime {
    protected readonly options: AgentRuntimeOptions;
    protected readonly store: MemoryAgentStore | AgentRegistryLike;
    protected readonly tools: AgentToolRegistry | AgentToolRegistryLike;
    protected readonly usageStore?: MemoryAiUsageStore | any;

    constructor(options: AgentRuntimeOptions = {}) {
        this.options = options;
        this.store = (options.store as any) ?? AgentRegistry;
        this.tools = options.tools ?? AgentTools;
        this.usageStore = options.usageStore ?? new MemoryAiUsageStore();
    }

    public get registry(): AgentToolRegistry | AgentToolRegistryLike {
        return this.tools;
    }

    public get usage(): any {
        return this.usageStore;
    }

    public async run(
        agentInput: AgentDefinition | string,
        input: string,
        options: AgentRunOptions = {},
    ): Promise<AgentRunResult> {
        const agent = resolveAgent(agentInput, this.store);
        const providerName = typeof options.provider === "string"
            ? options.provider
            : agent.provider ?? this.options.provider;
        const provider = typeof options.provider === "object" && options.provider !== null
            ? options.provider
            : (providerName && typeof providerName === "object"
                ? providerName
                : AiProviderRegistry.resolve(typeof providerName === "string" ? providerName : undefined));
        if (!provider) {
            throw new AgentError(
                "AGENT_PROVIDER_MISSING",
                `No AI provider is configured for agent "${agent.name}"`,
                {agent: agent.name, provider: providerName},
            );
        }

        const runId = randomId();
        const startedAt = new Date().toISOString();
        const trace = async (event: AgentTraceEvent) => {
            await (options.onTrace ?? this.options.onTrace)?.(event);
        };

        const memory = options.metadata?.memory as any
            ?? agent.memory
            ?? this.options.memory;
        const guardrails = [
            ...(this.options.guardrails ?? []),
            ...(agent.guardrails ?? []),
        ];
        const tools = toolDefinitions(agent, this.tools);
        const maxSteps = options.maxSteps ?? agent.maxSteps ?? this.options.maxSteps ?? 8;

        await trace({type: "run.start", runId, agent: agent.name, input});

        const messages: AiMessage[] = [
            ...(memory?.load ? await memory.load({agent, input, metadata: options.metadata}) : []),
        ];
        if (agent.instructions && !messages.some(message => message.role === "system")) {
            messages.push({role: "system", content: agent.instructions});
        }
        messages.push({role: "user", content: input});

        for (const guardrail of guardrails) {
            blocked(
                await guardrail.check({
                    agent,
                    runId,
                    phase: "before-run",
                    input,
                    metadata: options.metadata,
                }),
                guardrail,
                "before-run",
            );
        }

        const steps: AgentStep[] = [];
        let usage = emptyUsage();
        let output = "";

        for (let index = 0; index < maxSteps; index++) {
            await trace({type: "step.start", runId, index});
            const request: AiChatRequest = {
                model: options.model ?? agent.model ?? this.options.model,
                messages,
                ...(tools.length ? {tools} : {}),
                metadata: options.metadata,
            };

            const response = await provider.chat(request, {signal: options.signal, metadata: options.metadata});
            usage = addUsage(usage, response.usage);
            const responseMessage = messageOf(response);
            messages.push(responseMessage);
            await trace({type: "provider.response", runId, index, response});

            for (const guardrail of guardrails) {
                const result = await guardrail.check({
                    agent,
                    runId,
                    phase: "after-response",
                    response,
                    metadata: options.metadata,
                });
                blocked(result, guardrail, "after-response");
                if (result && typeof result.value === "string") {
                    responseMessage.content = result.value;
                }
            }

            const step: AgentStep = {index, response};
            steps.push(step);

            const calls = response.toolCalls ?? [];
            if (!calls.length) {
                output = responseMessage.content;
                break;
            }

            const toolMap = new Map(tools.map(tool => [tool.name, tool]));
            step.toolCalls = [];
            for (const call of calls) {
                const tool = toolMap.get(call.name) ?? (this.tools as any).get?.(call.name);
                if (!tool) {
                    throw new AgentError(
                        "AGENT_TOOL_NOT_FOUND",
                        `Agent "${agent.name}" called unknown tool "${call.name}"`,
                        {agent: agent.name, tool: call.name},
                    );
                }
                for (const guardrail of guardrails) {
                    blocked(
                        await guardrail.check({
                            agent,
                            runId,
                            phase: "before-tool",
                            tool,
                            toolInput: call.arguments,
                            metadata: options.metadata,
                        }),
                        guardrail,
                        "before-tool",
                    );
                }

                const toolStart = Date.now();
                await trace({type: "tool.start", runId, index, tool: call.name, input: call.arguments});
                try {
                    const result = await tool.execute(call.arguments, {
                        runId,
                        agent: agent.name,
                        principal: options.metadata?.principal,
                        signal: options.signal,
                        metadata: options.metadata,
                    });
                    step.toolCalls.push({call, result, durationMs: Date.now() - toolStart});
                    messages.push({
                        role: "tool",
                        name: call.name,
                        toolCallId: call.id,
                        content: typeof result === "string" ? result : JSON.stringify(result ?? null),
                    });
                    await trace({type: "tool.end", runId, index, tool: call.name, result});
                } catch (error: any) {
                    const message = error?.message ?? String(error);
                    step.toolCalls.push({call, error: message, durationMs: Date.now() - toolStart});
                    messages.push({
                        role: "tool",
                        name: call.name,
                        toolCallId: call.id,
                        content: JSON.stringify({error: message}),
                    });
                    await trace({type: "tool.end", runId, index, tool: call.name, error: message});
                }
            }
        }

        if (!output) {
            throw new AgentError(
                "AGENT_MAX_STEPS",
                `Agent "${agent.name}" did not produce a final answer after ${maxSteps} step(s)`,
                {agent: agent.name, maxSteps},
            );
        }

        const finishedAt = new Date().toISOString();
        const result: AgentRunResult = {
            runId,
            agent: agent.name,
            output,
            messages,
            steps,
            usage,
            startedAt,
            finishedAt,
            metadata: options.metadata,
        };

        if (memory?.save) {
            await memory.save({
                agent,
                runId,
                messages,
                output,
                usage,
                metadata: options.metadata,
            });
        }

        if (this.usageStore?.record) {
            await this.usageStore.record({
                runId,
                provider: provider.name,
                model: requestModel(agent, options, this.options),
                agent: agent.name,
                usage,
                at: finishedAt,
                metadata: options.metadata,
            });
        }

        await trace({type: "run.end", runId, result});
        return result;
    }
}

interface AgentRegistryLike {
    get(name: string): AgentDefinition | undefined;
}

function requestModel(agent: AgentDefinition, options: AgentRunOptions, runtime: AgentRuntimeOptions): string | undefined {
    return options.model ?? agent.model ?? runtime.model;
}
