# Plugin System

**Files:** `source/core/plugins/`
**Import:** `import { definePlugin, PluginScope } from "raiton/core"`

> **Navigation:** [← injection.md](injection.md) | [↑ core/](README.md) | [config.md →](config.md)

## `PluginScope`

Each plugin receives a `PluginScope` that gives it isolated access to the router, middleware and hooks. Child scopes share their parent. See `source/core/plugins/scope.ts`.

```typescript
class PluginScope {
  hooks: HookStore           // Hooks partagés avec le parent
  middleware: MiddlewarePipeline  // Pipeline partagé avec le parent
  router: Router             // Routeur partagé avec le parent
}
```

### Methods

| Method | Description |
|---------|-------------|
| `use(mw)` | Adds a middleware. If the object has a `setup` method with 1 parameter, it is treated as a plugin. |
| `route(method, path, handler, version?)` | Adds a route |
| `get/post/put/patch/delete/options/head/trace(path, handler, version?)` | Routing shortcuts |
| `register(plugin)` | Registers a sub-plugin in a child scope |
| `addHook(name, fn)` | Adds a lifecycle hook |

### How `register()` and `use()` work

```typescript
// Dans PluginScope :

register(plugin) {
  // Si plugin.setup est une fonction à 1 paramètre :
  const child = new PluginScope(this)  // Scope enfant
  plugin.setup(child)                   // Le plugin reçoit son scope isolé
}

use(mw) {
  // Si l'objet a setup() à 1 paramètre → traité comme plugin
  if (typeof mw === 'object' && 'setup' in mw && mw.setup.length === 1) {
    mw.setup(this)  // Middleware enregistré directement
    return
  }
  // Sinon → middleware standard
  this.middleware.use(mw)
}
```

**Rule:** a plugin has `setup(scope: PluginScope)` with **1 parameter**. A standard middleware receives `({context, next})`.

### Parent-child propagation

```typescript
const parent = new PluginScope()        // hooks, middleware, router → nouveaux
const child = new PluginScope(parent)   // hooks, middleware, router → ceux du parent
```

Child scopes **share** the same references as the parent. A middleware added in the child is also visible to the parent and vice versa.

## `definePlugin`

Utility function to create a plugin:

```typescript
import { definePlugin } from "raiton/core"

const monPlugin = definePlugin((scope) => {
  scope.get("/status", () => ({ status: "ok" }))
}, "status-plugin")
```

## `@Plugin` and the `.plugin.ts` artifact

A class decorated with `@Plugin()` is an injectable plugin. It is registered as a singleton, then its `setup(scope)` is called on mount.
`*.plugin.ts` files are classified on the `hmr:plugin` HMR channel and
discovered by the scan (or by `artifacts.bridge.ts`):

```typescript
import { Inject, Plugin } from "raiton/framework"
import type { PluginScope } from "raiton/core"

@Plugin({ name: "telemetry" })
export class TelemetryPlugin {
  constructor(@Inject(MetricsService) private readonly metrics: MetricsService) {}

  setup(scope: PluginScope) {
    scope.addHook("onResponse", (context) => this.metrics.record(context))
  }
}
```

`app.register(TelemetryPlugin)` consumes the same class without going through the
scan. `pluginFromConstruct()` and `resolvePlugin()` (exported by
`raiton/core`) adapt a decorated class to the historical `{name, setup}`
interface.

## Examples

### Telemetry plugin

```typescript
const telemetryPlugin = {
  name: "telemetry",
  setup(scope: PluginScope) {
    scope.use(async ({ context, next }) => {
      const start = Date.now()
      await next()
      const duration = Date.now() - start
      console.log(`${context.req.method} ${context.req.url} ${duration}ms`)
    })
  },
}

app.register(telemetryPlugin)
```

### Plugin with routes

```typescript
const healthPlugin = {
  name: "health",
  setup(scope: PluginScope) {
    scope.get("/health", () => ({ status: "ok", uptime: process.uptime() }))
    scope.get("/health/db", async () => {
      const db = Injection.get<DatabaseService>("database")
      return { db: await db.ping() }
    })
  },
}

app.register(healthPlugin)
```

### Plugin with hooks

```typescript
const maintenancePlugin = {
  name: "maintenance",
  setup(scope: PluginScope) {
    scope.addHook("onRequest", (ctx) => {
      if (isMaintenanceMode()) {
        ctx.reply.status(503)
        ctx.reply.send({ error: "Maintenance en cours" })
        // Ne pas appeler next() → bloque la requête
      }
    })
  },
}
```

### Sub-plugin in a child scope

```typescript
const parentPlugin = {
  name: "parent",
  setup(scope: PluginScope) {
    scope.get("/parent", () => "parent")

    // Sous-plugin isolé
    scope.register({
      name: "child",
      setup(childScope: PluginScope) {
        childScope.get("/child", () => "child")
      },
    })
  },
}
```

### Composing multiple plugins

```typescript
app
  .register(bodyParserPlugin())      // Plugin intégré
  .register(healthPlugin)            // Plugin perso
  .register(openApiPlugin({          // Plugin OpenAPI
    title: "Mon API",
    endpoint: "/docs/json",
  }))
  .use(monMiddleware)                // Middleware global
```

## Difference between `register()` and `use()`

| Method | Usage | Behavior |
|---------|-------|-------------|
| `register(plugin)` | Plugin with `setup(scope)` | Creates an isolated child scope |
| `use(plugin)` | Plugin with `setup(scope)` (1 parameter) | Uses the current scope |
| `use(mw)` | Standard middleware `({context, next})` | Adds to the stack |

---

[← injection.md](injection.md) | [↑ core/](README.md) | [config.md →](config.md)
