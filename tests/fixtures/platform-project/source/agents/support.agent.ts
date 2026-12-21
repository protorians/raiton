import { Agent, AgentTool } from "../../../../../source/framework/agents/decorators.ts";

@Agent({ name: "support", instructions: "Answer support questions." })
export class SupportAgent {
    @AgentTool({ name: "ping", description: "Ping the support agent" })
    ping() {
        return "pong";
    }
}
