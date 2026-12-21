import { Injection } from "../injection/index.ts";
import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";
import type { AgentDefinition, AgentGuardrail } from "../../types/agent.ts";
import type { AiToolDefinition } from "../../types/ai.ts";
import { getAgentGuardrails, getAgentMetadata, getAgentTools } from "./metadata.ts";

/**
 * Build an agent definition from a class decorated with `@Agent()`.
 *
 * Tool and guardrail methods are resolved lazily so the definition can be
 * registered during the scan, before the container is fully populated.
 */
export function agentFromConstruct(construct: any): AgentDefinition {
    const metadata = getAgentMetadata(construct.prototype ?? construct);
    const tools: AiToolDefinition[] = getAgentTools(construct.prototype).map((tool) => ({
        name: tool.name || tool.propertyKey,
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema,
        scopes: tool.scopes,
        destructive: tool.destructive,
        execute: (input, context) => {
            const instance = Injection.resolve<any>(construct);
            const method = instance?.[tool.propertyKey];
            if (typeof method !== "function") {
                throw new Error(`Agent tool "${tool.propertyKey}" is not a method`);
            }
            return method.call(instance, input, context);
        },
    }));

    const guardrails: AgentGuardrail[] = getAgentGuardrails(construct.prototype).map((guardrail) => ({
        name: guardrail.name || guardrail.propertyKey,
        check: (context) => {
            const instance = Injection.resolve<any>(construct);
            const method = instance?.[guardrail.propertyKey];
            if (typeof method !== "function") {
                throw new Error(`Agent guardrail "${guardrail.propertyKey}" is not a method`);
            }
            return method.call(instance, context);
        },
    }));

    return {
        name: metadata.name || construct.name,
        description: metadata.description,
        instructions: metadata.instructions,
        model: metadata.model,
        provider: metadata.provider,
        maxSteps: metadata.maxSteps,
        tools,
        guardrails,
        metadata: metadata.metadata,
    };
}

export function isAgentConstruct(value: unknown): boolean {
    if (typeof value !== "function") return false;
    const prototype = (value as any).prototype ?? value;
    return (
        Boolean(Reflect.getMetadata(METADATA_KEYS.AGENT, prototype)) ||
        Boolean(Reflect.getMetadata(METADATA_KEYS.AGENT, value))
    );
}
