import { AgentRuntime } from "../../core/agents/runtime.ts";
import { AgentToolRegistry } from "../../core/agents/tool-registry.ts";
import { MemoryAgentStore } from "../../core/agents/store.ts";
import { MemoryAiUsageStore } from "../../core/ai/usage.ts";
import type { AiProvider } from "../../types/ai.ts";

export interface AgentHarness {
    runtime: AgentRuntime;
    store: MemoryAgentStore;
    tools: AgentToolRegistry;
    usage: MemoryAiUsageStore;
}

/** Isolated agent runtime for tests. */
export function createAgentHarness(provider: AiProvider): AgentHarness {
    const store = new MemoryAgentStore();
    const tools = new AgentToolRegistry();
    const usage = new MemoryAiUsageStore();
    const runtime = new AgentRuntime({
        provider,
        store,
        tools,
        usageStore: usage,
    });
    return { runtime, store, tools, usage };
}
