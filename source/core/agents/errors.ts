export class AgentError extends Error {
    public readonly name = "AgentError";

    constructor(
        public readonly code:
            | "AGENT_NOT_FOUND"
            | "AGENT_PROVIDER_MISSING"
            | "AGENT_TOOL_NOT_FOUND"
            | "AGENT_MAX_STEPS"
            | "AGENT_GUARDRAIL_BLOCKED"
            | "AGENT_RUN_FAILED",
        message: string,
        public readonly details?: Record<string, unknown>,
    ) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
