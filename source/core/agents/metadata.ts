import "reflect-metadata";
import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";

export interface AgentMetadata {
    name?: string;
    description?: string;
    instructions?: string;
    model?: string;
    provider?: string;
    maxSteps?: number;
    metadata?: Record<string, unknown>;
}

export interface AgentToolMetadata {
    propertyKey: string;
    name?: string;
    description?: string;
    inputSchema?: unknown;
    outputSchema?: unknown;
    scopes?: string[];
    destructive?: boolean;
}

export interface AgentGuardrailMetadata {
    propertyKey: string;
    name?: string;
}

function holderOf(target: any): any {
    return target?.prototype ?? target;
}

export function getAgentMetadata(target: any): AgentMetadata {
    const holder = holderOf(target);
    let metadata: AgentMetadata | undefined = Reflect.getMetadata(METADATA_KEYS.AGENT, holder);
    if (!metadata) {
        metadata = {
            name: typeof target?.name === "string" ? target.name : undefined,
        };
        Reflect.defineMetadata(METADATA_KEYS.AGENT, metadata, holder);
    }
    return metadata;
}

export function pushAgentTool(target: any, tool: AgentToolMetadata): void {
    const holder = holderOf(target);
    const tools = getAgentTools(holder);
    if (tools.some((entry) => entry.propertyKey === tool.propertyKey)) {
        throw new Error(`Agent tool "${tool.propertyKey}" is declared twice`);
    }
    tools.push(tool);
    Reflect.defineMetadata(METADATA_KEYS.AGENT_TOOLS, tools, holder);
}

export function getAgentTools(target: any): AgentToolMetadata[] {
    const holder = holderOf(target);
    return Reflect.getMetadata(METADATA_KEYS.AGENT_TOOLS, holder) ?? [];
}

export function pushAgentGuardrail(target: any, guardrail: AgentGuardrailMetadata): void {
    const holder = holderOf(target);
    const guardrails = getAgentGuardrails(holder);
    if (guardrails.some((entry) => entry.propertyKey === guardrail.propertyKey)) {
        throw new Error(`Agent guardrail "${guardrail.propertyKey}" is declared twice`);
    }
    guardrails.push(guardrail);
    Reflect.defineMetadata(METADATA_KEYS.AGENT_GUARDRAILS, guardrails, holder);
}

export function getAgentGuardrails(target: any): AgentGuardrailMetadata[] {
    const holder = holderOf(target);
    return Reflect.getMetadata(METADATA_KEYS.AGENT_GUARDRAILS, holder) ?? [];
}
