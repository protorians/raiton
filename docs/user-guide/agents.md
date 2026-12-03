# Agents & IA

> **Navigation :** [← modules](modules.md) | [vault →](vault.md)

Raiton fournit les contrats et le runtime, pas un fournisseur LLM. Un package `@raiton/ai` implémente `AiProvider` ; les applications déclarent ensuite des agents et des outils.

## Fournisseur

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

## Agent programmatique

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

## Agent par décorateur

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

Les fichiers `*.agent.ts` sont découverts par le scan. Chaque outil peut porter `inputSchema`, `outputSchema`, `scopes` et `destructive`, ce qui permet de le relier aux règles MCP et à l'audit.

## Mémoire, guardrails, usage

- `AgentMemory` : chargement et sauvegarde de l'historique (`MemoryAgentMemory` fourni pour les tests).
- `AgentGuardrail` : `before-run`, `before-tool`, `after-response`.
- `AiUsageStore` : tokens, coût et modèle par run/agent.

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

Les agents, outils et guardrails sont exposés dans le manifeste (`manifest.agents`), ce qui permet aux clients IA de les découvrir.
