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

## Bun 1.5 capabilities

Bun 1.5 is the recommended runtime. `detectRuntimeCapabilities()` from
`raiton/framework` reports the detected version, integrated tools, new APIs and
limitations; `raiton doctor --json` and the manifest expose the same data.
Bun < 1.5 keeps working for compatible features with a non-blocking
`BUN_VERSION` diagnostic.

- **Explicit modes**: `raiton dev` and `raiton build -d` run with
  `development: true`; `raiton start` and `raiton build` force
  `development: false`, regardless of `NODE_ENV`. `reusePort` is only enabled
  explicitly.
- **Server options**: `development`, `http2`, `reusePort`, `idleTimeout`,
  `websocket.backpressure`, `disallowCodeGeneration` and `allowedHosts` are
  forwarded from config/application to the runtime adapter.
- **HTTP/2**: Bun-only opt-in with TLS. Node.js/Deno fail with
  `HTTP2_UNSUPPORTED_RUNTIME`; WebSocket upgrades over HTTP/2 are refused with
  `426 WEBSOCKET_HTTP2_UNSUPPORTED` (Bun 1.5 limits: no WebSockets, server push
  or trailers).
- **Idle cost**: when no scheduler jobs are registered the scheduler is not
  started; disabled compression installs no middleware, wrapper or allocation.
- **New APIs**: `Bun.FetchSession`, `Bun.Archive`, `Bun.diff`,
  `Promise.allKeyed`, `Bun.Glob`, `Bun.redis`, `bun:sqlite` and
  `Bun.ModuleGraph` are accessed lazily or through Raiton helpers with portable
  fallbacks/explicit diagnostics.

See [bun-1.5.md](bun-1.5.md) for the full guide.

---

[← api](api/README.md) | [env →](env.md)
