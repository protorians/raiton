import type {AgentMemory} from "../../types/agent.ts";
import type {AiMessage} from "../../types/ai.ts";

/** Simple bounded conversation memory for tests and single-process agents. */
export class MemoryAgentMemory implements AgentMemory {
    protected readonly histories = new Map<string, AiMessage[]>();
    protected readonly limit: number;

    constructor(limit = 40) {
        this.limit = limit;
    }

    load(input: {agent: {name: string}}): AiMessage[] {
        return [...(this.histories.get(input.agent.name) ?? [])];
    }

    save(input: {
        agent: {name: string};
        messages: AiMessage[];
        output: string;
    }): void {
        const history = input.messages
            .filter(message => message.role !== "system")
            .slice(-this.limit);
        this.histories.set(input.agent.name, history);
    }

    clear(agent?: string): void {
        if (agent) this.histories.delete(agent);
        else this.histories.clear();
    }
}
