# Plugin

> **Navigation:** [← event](event.md) | [↑ decorators/](README.md)

`@Plugin()` declares a class as a reusable Raiton plugin.

## Import

```typescript
import { Plugin } from "raiton/framework"
import type { PluginScope } from "raiton/core"
```

## Signature

```typescript
@Plugin(options?: { name?: string })
class MonPlugin {
  setup(scope: PluginScope): void | Promise<void>
}
```

The name is optional; the class name is used by default. Each plugin
has a unique identity that prevents double mounting.

## Why use it

- group routes, middlewares and hooks into a reusable unit;
- inject services into the plugin like any other artifact;
- discover the plugin automatically through the `.plugin.ts` suffix;
- publish it in a package or declare it in `artifacts.bridge.ts`.

## Example

```typescript
import { Inject, Plugin } from "raiton/framework"
import type { PluginScope } from "raiton/core"
import { MetricsService } from "../services/metrics.service.ts"

@Plugin({ name: "metrics" })
export class MetricsPlugin {
  constructor(@Inject(MetricsService) private readonly metrics: MetricsService) {}

  setup(scope: PluginScope) {
    scope.addHook("onResponse", (context) => this.metrics.record(context))
  }
}
```

The `source/plugins/metrics.plugin.ts` file is mounted by the scan. It can
also be registered explicitly:

```typescript
app.register(MetricsPlugin)
```

## Rules

- the class must expose a `setup(scope)` method;
- the class is registered as a singleton in the container;
- `@Plugin()` replaces `@Injectable()` on the plugin class;
- the dedicated artifact suffix is `.plugin.ts` (or compiled `.plugin.js`);
- an already mounted plugin is not installed a second time.

## Discovery

| Location | Behavior |
|---|---|
| `*.plugin.ts` in `rootDir` | Discovered and mounted by the scan |
| `app.register(MonPlugin)` | Mounted at bootstrap |
| `{ plugin: MonPlugin }` in `artifacts.bridge.ts` | Mounted by the bridge |
| `package.json#raiton.artifacts` | Discovered in a direct dependency |

---

[← event](event.md) | [↑ decorators/](README.md)
