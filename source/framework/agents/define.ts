import type { AgentDefinition, AgentGuardrail } from "../../types/agent.ts";
import type { AiToolDefinition } from "../../types/ai.ts";
import { AgentRegistry } from "../../core/agents/store.ts";
import { AgentTools } from "../../core/agents/tool-registry.ts";
import { AgentError } from "../../core/agents/errors.ts";

export interface DefineAgentOptions {
    /** Register the agent in the process-wide store. Defaults to true. */
    register?: boolean;
}

/** Declare an agent programmatically. */
export function defineAgent(agent: AgentDefinition, options: DefineAgentOptions = {}): AgentDefinition {
    if (!agent?.name?.trim()) {
        throw new AgentError("AGENT_RUN_FAILED", "An agent must have a non-empty name");
    }
    if (options.register !== false) AgentRegistry.register(agent);
    return agent;
}

export interface DefineToolOptions {
    /** Register the tool in the global tool registry. Defaults to true. */
    register?: boolean;
}

/** Declare a reusable agent tool. */
export function defineTool(tool: AiToolDefinition, options: DefineToolOptions = {}): AiToolDefinition {
    if (!tool?.name?.trim()) {
        throw new AgentError("AGENT_RUN_FAILED", "An agent tool must have a non-empty name");
    }
    if (typeof tool.execute !== "function") {
        throw new AgentError("AGENT_RUN_FAILED", `Agent tool "${tool.name}" must implement execute()`);
    }
    if (options.register !== false) AgentTools.register(tool);
    return tool;
}

/** Declare a reusable guardrail. */
export function defineGuardrail(guardrail: AgentGuardrail): AgentGuardrail {
    if (!guardrail?.name?.trim()) {
        throw new AgentError("AGENT_RUN_FAILED", "A guardrail must have a non-empty name");
    }
    if (typeof guardrail.check !== "function") {
        throw new AgentError("AGENT_RUN_FAILED", `Guardrail "${guardrail.name}" must implement check()`);
    }
    return guardrail;
}

export function getAgent(name: string): AgentDefinition | undefined {
    return AgentRegistry.get(name);
}

export function listAgents(): AgentDefinition[] {
    return AgentRegistry.list();
}
