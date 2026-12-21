import "reflect-metadata";
import { LifetimeEnum } from "@protorians/core";
import { Injectable } from "../decorators/injection.decorator.ts";
import { METADATA_KEYS } from "../constants/decorators.constant.ts";
import {
    getAgentMetadata,
    pushAgentGuardrail,
    pushAgentTool,
    type AgentGuardrailMetadata,
    type AgentMetadata,
    type AgentToolMetadata,
} from "../../core/agents/metadata.ts";
import { agentFromConstruct, isAgentConstruct } from "../../core/agents/builder.ts";
import { AgentRegistry } from "../../core/agents/store.ts";

export interface AgentOptions extends AgentMetadata {
    name?: string;
}

/**
 * Declare a class-based agent. Methods decorated with `@AgentTool()` become
 * callable tools, and methods decorated with `@AgentGuardrail()` become
 * guardrails.
 */
export function Agent(options: AgentOptions = {}) {
    return (target: any) => {
        const name = options.name || target.name;
        if (!name) throw new Error("An @Agent() class must have a name");

        Injectable(LifetimeEnum.SINGLETON, name)(target);
        const metadata = getAgentMetadata(target.prototype ?? target);
        Object.assign(metadata, options, { name });
        Reflect.defineMetadata(METADATA_KEYS.AGENT, metadata, target.prototype ?? target);

        AgentRegistry.register(agentFromConstruct(target));
    };
}

export function AgentTool(options: Omit<AgentToolMetadata, "propertyKey"> = {}) {
    return (target: any, propertyKey: string) => {
        pushAgentTool(target, { propertyKey, ...options });
    };
}

export function AgentGuardrail(options: Omit<AgentGuardrailMetadata, "propertyKey"> = {}) {
    return (target: any, propertyKey: string) => {
        pushAgentGuardrail(target, { propertyKey, ...options });
    };
}

export { getAgentMetadata, isAgentConstruct };

/** Re-register an agent class after a bridge or HMR reload. */
export function registerAgentConstruct(construct: any): void {
    if (!isAgentConstruct(construct)) return;
    AgentRegistry.register(agentFromConstruct(construct));
}
