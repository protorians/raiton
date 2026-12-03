# Runtime

**Files:** `source/framework/runtime/`
**Import:** `import { Runtime, RuntimeType } from "raiton/framework"`

> **Navigation:** [← framework/](README.md) | [↑ framework/](README.md) | [responses.md →](responses.md)

## `Runtime`

Runtime adapter factory. Automatically chooses the HTTP server implementation based on the environment.

```typescript
class Runtime {
  constructor(public readonly type: RuntimeType)

  get isNode(): boolean
  get isDeno(): boolean
  get isBun(): boolean

  adapter(): RuntimeAdapterInterface
  createServer(handler: RuntimeHandlerCallable): RuntimeServerInterface
}
```

### Creation

```typescript
// Détection automatique (dans RaitonThread.setup) :
// Bun si présent, sinon Deno si présent, sinon Node
const defaultRuntime = isBunUsed
  ? RuntimeType.Bun
  : (isDenoUsed ? RuntimeType.Deno : RuntimeType.Node)

// Manuel :
const runtime = new Runtime(RuntimeType.Bun)
const runtime = new Runtime(RuntimeType.Node)
const runtime = new Runtime(RuntimeType.Deno)
```

### Server creation

```typescript
const runtime = new Runtime(RuntimeType.Bun)
const server = runtime.createServer(async (req, reply) => {
  reply.send({ message: "Hello" })
})
await server.listen(3000, "0.0.0.0")
```

## Available adapters

### `bunRuntime` (Bun.serve)

**File:** `source/framework/runtime/bun/server.ts`

Uses `Bun.serve()` natively for maximum performance.

```typescript
// Utilisation interne :
const server = bunRuntime.createServer(handler)
await server.listen(port, hostname)
```

- **TCP**: `Bun.listen({ ... })`
- **Requests**: native `Request` / `Response`
- **Recommended** for production

### `nodeRuntime` (Node.js HTTP)

**Files:** `source/framework/runtime/node/`

Uses `node:http.createServer()` with wrappers to standardize the interface.

```typescript
// Fichiers :
node/
├── server.ts    → nodeRuntime.createServer(handler) → listen(port, hostname)
├── request.ts   → NodeRequest (wrapper IncomingMessage)
└── reply.ts     → NodeReply (wrapper ServerResponse)
```

- `NodeRequest`: wrapper around `IncomingMessage` with the `RequestInterface` interface
- `NodeReply`: wrapper around `ServerResponse` with the `ReplyInterface` interface

### `denoRuntime` (Deno.serve)

**File:** `source/framework/runtime/deno/server.ts`

Uses `Deno.serve()` and `Deno.upgradeWebSocket()` for sockets.

- **Server**: `Deno.serve({ port, hostname })`
- **Requests**: native `Request` / `Response`
- **Sockets**: `Deno.upgradeWebSocket()`
- **Recommended** for stable, fast production on Deno

## `RuntimeAdapterInterface` interface

```typescript
interface RuntimeAdapterInterface {
  createServer(handler: RuntimeHandlerCallable): RuntimeServerInterface
}

interface RuntimeServerInterface {
  listen(port: number, hostname?: string): Promise<void>
}
```

## Usage example

```typescript
import { Runtime, RuntimeType } from "raiton/framework"
import type { ThreadInterface } from "raiton/types"
import { Application } from "raiton/core"
import "reflect-metadata"

export default async function (thread: ThreadInterface) {
  const app = new Application({ port: 3000 })

  // Runtime est configuré automatiquement par thread.setup()
  // Mais on peut spécifier manuellement :
  return await thread
    .setup({ application: app, runtime: RuntimeType.Bun })
    .run()
}
```

## Automatic detection

In `RaitonThread.setup()`:

```typescript
setup({ application, runtime }) {
  const defaultRuntime = typeof Bun !== 'undefined'
    ? RuntimeType.Bun
    : RuntimeType.Node

  this.runtime = new Runtime(runtime || defaultRuntime)
  this.application = application
}
```

If no runtime is specified, Raiton automatically detects:
- **Bun** if `globalThis.Bun` is defined
- **Node.js** otherwise

---

[← framework/](README.md) | [↑ framework/](README.md) | [responses.md →](responses.md)
