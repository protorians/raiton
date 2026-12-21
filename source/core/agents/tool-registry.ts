import type { AgentToolRegistryLike } from "../../types/agent.ts";
import type { AiToolDefinition } from "../../types/ai.ts";
import { AgentError } from "./errors.ts";

/** Registry of tools an agent may call. */
export class AgentToolRegistry implements AgentToolRegistryLike {
    protected readonly tools = new Map<string, AiToolDefinition>();

    register(tool: AiToolDefinition): AiToolDefinition {
        if (!tool?.name?.trim()) {
            throw new AgentError("AGENT_RUN_FAILED", "An agent tool must have a non-empty name");
        }
        this.tools.set(tool.name, tool);
        return tool;
    }

    registerMany(tools: AiToolDefinition[]): this {
        for (const tool of tools) this.register(tool);
        return this;
    }

    get(name: string): AiToolDefinition | undefined {
        return this.tools.get(name);
    }

    list(): AiToolDefinition[] {
        return [...this.tools.values()].sort((left, right) => left.name.localeCompare(right.name));
    }

    resolve(names?: string[]): AiToolDefinition[] {
        if (!names?.length) return [];
        return names.map((name) => {
            const tool = this.tools.get(name);
            if (!tool) {
                throw new AgentError("AGENT_TOOL_NOT_FOUND", `Agent tool "${name}" was not found`, { tool: name });
            }
            return tool;
        });
    }

    unregister(name: string): boolean {
        return this.tools.delete(name);
    }

    clear(): void {
        this.tools.clear();
    }
}

/** Process-wide tool registry shared by modules and application code. */
export const AgentTools = new AgentToolRegistry();
