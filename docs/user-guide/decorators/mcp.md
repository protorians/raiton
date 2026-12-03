# `@McpServer()` and MCP decorators

> **Navigation:** [← guard](guard.md) | [scheduler →](scheduler.md)

The MCP decorators are used to define a **Model Context Protocol** server: tools, prompts and resources accessible to AI clients.

## Related decorators

- `@McpServer()`
- `@McpTool()`
- `@McpPrompt()`
- `@McpResource()`
- `@McpResourceTemplate()`
- `@McpArg()` (alias `@McpArgument()`)

## Why use it

- group logic exposed to AI clients in a class
- keep a structure consistent with HTTP controllers
- reuse dependency injection

## How to use it

- mark the class with `@McpServer({ name, version, path })`
- add the elements on the methods
- declare the parameters with `@McpArg` in argument order
- if a method has no `@McpArg`, it receives the full input object as its first argument

## Example

```typescript
import { McpServer, McpTool, McpResource, McpArg } from "raiton/framework"

@McpServer({ name: "math", version: "1.0.0", path: "/mcp" })
export class MathServer {
  @McpTool({ name: "add", description: "Additionne deux nombres" })
  add(
    @McpArg("a", "Premier opérande", Number) a: number,
    @McpArg("b", "Second opérande", Number) b: number,
  ) {
    return a + b
  }

  @McpResource({ uri: "config://app", name: "Configuration", mimeType: "application/json" })
  config() {
    return { env: "production" }
  }
}
```

## Options

`@McpServer` accepts `name`, `version`, `description`, `path` and `instructions`.

`@McpResourceTemplate` accepts `uriTemplate`, `name`, `description` and `mimeType`; the `{...}` variables of the URI are passed to the method.

## Advantages

- declarative, readable API
- type metadata to automatically generate the argument schema
- no separate server: coexists with HTTP and sockets

## Drawbacks

- type inference relies on the metatype provided to `@McpArg`
- some elements (e.g. SSE notifications) remain simple

---

[← guard](guard.md) | [scheduler →](scheduler.md)
