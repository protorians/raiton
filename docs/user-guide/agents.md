# Agents & AI

> **Navigation:** [← Bolts](modules.md) | [vault →](vault.md)

Raiton provides the contracts and the runtime, not an LLM provider. An `@raiton/ai` package implements `AiProvider`; applications then declare agents and tools.

## Provider

```ts
import {defineProvider} from "raiton/framework"

export const provider = defineProvider({
  name: "openai",
  async chat(request) {
    // appel HTTP, streaming, usage…
    return {
      model: request.model ?? "gpt",
      message: {role: "assistant", content: "…"},
    }
  },
})
```

## Programmatic agent

```ts
import {defineAgent, defineTool, AgentRuntime} from "raiton/framework"

const lookup = defineTool({
  name: "lookup",
  description: "Look up a record",
  execute: (input) => ({id: input.id}),
})

const assistant = defineAgent({
  name: "assistant",
  instructions: "Use tools when needed.",
  model: "gpt",
  tools: [lookup],
})

const runtime = new AgentRuntime({provider: "openai"})
const result = await runtime.run(assistant, "Find record 42")
```

## Agent via decorator

```ts
import {Agent, AgentTool, AgentGuardrail} from "raiton/framework"

@Agent({name: "support", instructions: "Answer support questions."})
export class SupportAgent {
  @AgentTool({name: "order", description: "Read an order"})
  order(input: {id: string}) {
    return this.orders.get(input.id)
  }

  @AgentGuardrail({name: "allow"})
  allow() {
    return {allowed: true}
  }
}
```

`*.agent.ts` files are discovered by the scan. Each tool can carry `inputSchema`, `outputSchema`, `scopes` and `destructive`, which makes it possible to tie it to MCP rules and to the audit.

## Memory, guardrails, usage

- `AgentMemory`: loading and saving of the history (`MemoryAgentMemory` provided for tests).
- `AgentGuardrail`: `before-run`, `before-tool`, `after-response`.
- `AiUsageStore`: tokens, cost and model per run/agent.

```ts
const runtime = new AgentRuntime({
  provider: "openai",
  memory: new MemoryAgentMemory(),
  usageStore: myUsageStore,
  onTrace: (event) => tracer(event),
})
```

## CLI

```bash
bun raiton agent list --json
bun raiton agent inspect support
```

Agents, tools and guardrails are exposed in the manifest (`manifest.agents`), which lets AI clients discover them.

## Agent documentation

Generate and verify the repository agent files and references:

```bash
bun raiton docs agents
bun raiton docs agents --check
```

This writes `AGENTS.md`, `CLAUDE.md`, `llms.txt` and `llms-full.txt` at the project root,
with the manifest, JSON schemas and CLI reference under `docs/generated/`.
