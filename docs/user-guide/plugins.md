# Plugins

> **Navigation:** [← injection](injection.md) | [cli →](cli.md)

Plugins are used to attach reusable features at application scale.

## Covered features

- [body-parser.md](body-parser.md)
- [security.md](security.md)
- [openapi/README.md](openapi/README.md)
- [mcp.md](mcp.md) (optional `mcpPlugin()` plugin)

## Overview

Most often, a project enables:
- the body parser to read requests
- basic HTTP security
- OpenAPI to document the API

Plugins are useful when you want to:
- centralize a configuration
- enable a building block only once at bootstrap
- avoid repeating the same initialization across several controllers

## Why use them

- attach cross-cutting behaviors without overloading controllers
- keep the bootstrap readable
- reuse a configuration across several applications

## How to use them

- install the relevant plugin first
- register it at application startup
- keep side effects as close to the bootstrap as possible

## Example

```typescript
import { Security, bodyParserPlugin, openApiPlugin } from "raiton/framework"

app.register(bodyParserPlugin())
app.register(Security.headers())
app.register(Security.cors())
app.register(openApiPlugin({
  route: "/docs",
  endpoint: "/docs/json"
}))
```

## Decorator-based plugins

A plugin can be a class decorated with `@Plugin()`. The class becomes an
injectable singleton: it receives its dependencies like a service and exposes its
mounting logic in `setup(scope)`.

```typescript
// source/plugins/audit.plugin.ts
import { Inject } from "raiton/framework"
import { Plugin } from "raiton/framework"
import type { PluginScope } from "raiton/core"
import { AuditService } from "../services/audit.service.ts"

@Plugin({ name: "audit" })
export class AuditPlugin {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  setup(scope: PluginScope) {
    scope.addHook("onRequest", (context) => this.audit.record(context))
    scope.use(async ({ context, next }) => {
      context.state.audited = true
      await next()
    })
  }
}
```

The **`.plugin.ts`** suffix is a dedicated artifact: the scan discovers it and mounts
the plugin automatically, with no entry in `main.ts`. The same plugin can be
consumed explicitly:

```typescript
import { AuditPlugin } from "./plugins/audit.plugin.ts"

app.register(AuditPlugin)
```

It can also be declared in `artifacts.bridge.ts`, or exported by a
self-describing package:

```typescript
export default defineArtifactBridge({
  artifacts: [
    AuditPlugin,                       // classe décorée
    "./plugins/audit.plugin.ts",       // module conventionnel
    { plugin: AuditPlugin },           // descripteur explicite
  ],
})
```

The name passed to `@Plugin({ name })` serves as a unique identity. A plugin that is already mounted
is not reinstalled; the manifest, `raiton artifact` and the debug surfaces
expose its origin (`scan`, `bridge` or `package`).

## Compression plugin

HTTP response compression is an opt-in plugin (`compressionPlugin()`), installed
automatically only when `compression.enabled` is true. Disabled, it adds no
middleware, wrapper or allocation on the request path.

```typescript
export default {
  rootDir: "./source",
  compression: {
    enabled: true,
    threshold: 1024,
    encodings: ["br", "gzip"],
    level: 6,
  },
}
```

It negotiates `Accept-Encoding` (including `q=0` and wildcard), sets
`Content-Encoding`/`Vary`, recomputes `Content-Length`, weakens `ETag`, and
skips empty bodies, `204`/`304`, `HEAD`, SSE, WebSocket upgrades, encoded
responses, `If-Range` and responses below the threshold. It uses the platform
`CompressionStream` and works on Bun, Node.js and Deno.

## Advantages

- reusable
- readable
- easy to attach at startup
- limits repetition

## Drawbacks

- poor composition can make the bootstrap too heavy
- too many plugins can mask the real startup logic

---

[← injection](injection.md) | [cli →](cli.md)
