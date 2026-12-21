import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { Agent, AgentGuardrail, AgentTool } from "../source/framework/agents/decorators.ts";
import { AgentRegistry } from "../source/core/agents/store.ts";
import { AgentTools } from "../source/core/agents/tool-registry.ts";
import { AgentRuntime } from "../source/core/agents/runtime.ts";
import { AgentError } from "../source/core/agents/errors.ts";
import { createAgentHarness } from "../source/framework/agents/testing.ts";
import { MemoryAgentMemory } from "../source/framework/agents/memory.ts";
import { defineAgent, defineTool } from "../source/framework/agents/define.ts";
import { ScriptedAiProvider } from "../source/framework/ai/testing.ts";
import type { AiChatResponse } from "../source/types/ai.ts";

afterEach(() => {
    AgentRegistry.clear();
    AgentTools.clear();
});

describe("agents", () => {
    it("runs a tool call and records usage", async () => {
        const provider = new ScriptedAiProvider([
            {
                model: "test",
                message: { role: "assistant", content: "" },
                toolCalls: [{ id: "call-1", name: "lookup", arguments: { id: "42" } }],
                usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
            },
            {
                model: "test",
                message: { role: "assistant", content: "The answer is 42" },
                usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 },
            },
        ]);

        const harness = createAgentHarness(provider);
        harness.tools.register({
            name: "lookup",
            description: "Look up an answer",
            execute: (input) => ({ answer: input.id }),
        });

        const agent = defineAgent({
            name: "assistant",
            instructions: "Answer with the tool result",
            tools: ["lookup"],
        });

        const result = await harness.runtime.run(agent, "What is the answer?");
        expect(result.output).toBe("The answer is 42");
        expect(result.steps).toHaveLength(2);
        expect(result.steps[0].toolCalls?.[0].result).toEqual({ answer: "42" });
        expect(result.usage.totalTokens).toBe(37);
        expect(harness.usage.total({ agent: "assistant" }).totalTokens).toBe(37);
    });

    it("blocks a run when a guardrail refuses", async () => {
        const provider = new ScriptedAiProvider();
        const runtime = new AgentRuntime({
            provider,
            guardrails: [{ name: "block-all", check: () => ({ allowed: false, reason: "no" }) }],
        });
        const agent = defineAgent({ name: "blocked" });
        await expect(runtime.run(agent, "hello")).rejects.toBeInstanceOf(AgentError);
    });

    it("persists conversation history in memory", async () => {
        const provider = new ScriptedAiProvider();
        const memory = new MemoryAgentMemory();
        const runtime = new AgentRuntime({ provider, memory });
        const agent = defineAgent({ name: "memory" });
        await runtime.run(agent, "first");
        const history = memory.load({ agent, input: "" });
        expect(history.some((message) => message.content === "first")).toBe(true);
    });

    it("builds an agent from decorators", async () => {
        @Agent({ name: "decorated", instructions: "Use the tool" })
        class DecoratedAgent {
            @AgentTool({ name: "echo", description: "Echo the input" })
            echo(input: { value: string }) {
                return { echo: input.value };
            }

            @AgentGuardrail({ name: "allow" })
            allow() {
                return { allowed: true };
            }
        }

        void DecoratedAgent;
        const agent = AgentRegistry.get("decorated");
        expect(agent).toBeDefined();
        expect(agent!.tools?.map((tool) => (typeof tool === "string" ? tool : tool.name))).toEqual(["echo"]);

        const provider = new ScriptedAiProvider([
            {
                model: "test",
                message: { role: "assistant", content: "" },
                toolCalls: [{ id: "c1", name: "echo", arguments: { value: "hi" } }],
            },
            { model: "test", message: { role: "assistant", content: "done" } },
        ]);
        const runtime = new AgentRuntime({ provider });
        const result = await runtime.run(agent!, "go");
        expect(result.output).toBe("done");
        expect(result.steps[0].toolCalls?.[0].result).toEqual({ echo: "hi" });
    });

    it("registers reusable tools with defineTool", () => {
        const tool = defineTool({ name: "ping", execute: () => "pong" });
        expect(AgentTools.get("ping")).toBe(tool);
        expect(AgentTools.list().map((entry) => entry.name)).toContain("ping");
    });

    it("rejects an unknown tool", async () => {
        const provider = new ScriptedAiProvider([
            {
                model: "test",
                message: { role: "assistant", content: "" },
                toolCalls: [{ id: "c", name: "missing", arguments: {} }],
            },
        ]);
        const runtime = new AgentRuntime({ provider });
        await expect(runtime.run(defineAgent({ name: "missing-tool" }), "x")).rejects.toBeInstanceOf(AgentError);
    });
});
