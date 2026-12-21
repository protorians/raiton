import type { AgentDefinition, AgentStore } from "../../types/agent.ts";

/** In-memory agent store used by tests and single-process applications. */
export class MemoryAgentStore implements AgentStore {
    protected readonly agents = new Map<string, AgentDefinition>();

    get(name: string): AgentDefinition | undefined {
        return this.agents.get(name);
    }

    list(): AgentDefinition[] {
        return [...this.agents.values()].sort((left, right) => left.name.localeCompare(right.name));
    }

    register(agent: AgentDefinition): AgentDefinition {
        if (!agent?.name?.trim()) {
            throw new Error("An agent must have a non-empty name");
        }
        this.agents.set(agent.name, agent);
        return agent;
    }

    unregister(name: string): boolean {
        return this.agents.delete(name);
    }

    clear(): void {
        this.agents.clear();
    }
}

/** Process-wide agent registry. */
export const AgentRegistry = new MemoryAgentStore();
