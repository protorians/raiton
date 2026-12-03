# Runtime

> **Navigation:** [← api](api/README.md) | [env →](env.md)

Raiton can run on several runtimes.
The chosen runtime determines how the HTTP server is created and managed.

## Recommended runtime

The project's primary runtime is Bun.

```typescript
import { RuntimeType } from "raiton/framework"

return await thread.setup({
  application: app,
  runtime: RuntimeType.Bun
}).run()
```

## Why use it

- explicitly choose the execution environment
- keep a single entry point for Bun, Node and Deno

## How to use it

- let Raiton detect the runtime if you do not want to impose one
- force `RuntimeType.Bun` if you target Bun first
- use `RuntimeType.Node` if you target a Node executable
- use `RuntimeType.Deno` if you run the application with Deno

## Advantages

- clear abstraction
- consistent integration in the bootstrap

## Limitations

- not all runtimes have the same level of maturity
- Bun is generally the most complete

---

[← api](api/README.md) | [env →](env.md)
