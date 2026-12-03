# Modules

> **Navigation:** [← architecture](architecture.md) | [agents →](agents.md)

The module core provides the common contract of the Raiton ecosystem: enableable capabilities, adapters, lifecycle, dependencies, health and service discovery.

## Declaring a module

```ts
import {defineModule} from "raiton/framework"

export const notifications = defineModule({
  name: "notifications",
  // `requires` lists other modules, not framework features (auth, events, …).
  capabilities: [
    {name: "email", default: true},
    {name: "sms", requires: ["email"]},
    {name: "push", default: false},
  ],
  provides: ["notifications:service"],
  adapter: {
    name: "memory",
    create: () => new MemoryNotifierAdapter(),
  },
  setup: async (context) => {
    context.services.set("notifications:service", context)
  },
  health: () => ({status: "ok"}),
})
```

A module can also be a DI class:

```ts
import {Module} from "raiton/framework"

@Module({name: "audit", capabilities: [{name: "trail", default: true}]})
export class AuditModule {
  setup(context) {}
  teardown(context) {}
  health() { return {status: "ok"} }
}
```

`*.module.ts` files are discovered by the scan. They are also accepted by the bridge and by self-describing packages.

## Configuration

```ts
// raiton.config.ts
export default {
  modules: {
    enabled: true,
    strict: false,
    install: ["notifications", "audit"],
    modules: {
      notifications: {
        capabilities: ["email", "sms"],
        options: {from: "noreply@example.com"},
      },
      audit: true,
    },
  },
}
```

A capability is enabled by default only if `default: true`. A required capability is enabled automatically; a contradictory selection fails at startup.

## Lifecycle

1. the scan or the bridge registers the module;
2. `RaitonThread` installs the modules after the artifacts are mounted;
3. the adapter is created, then `setup(context)` is called;
4. the `provides` tokens are exposed to the locator;
5. `health()` aggregates the status;
6. `teardown()` and `adapter.close()` are called on shutdown.

## CLI

```bash
bun raiton module list --json
bun raiton module inspect notifications
```

## Tests

```ts
import {createModuleHarness, defineModule} from "raiton/framework"

const harness = createModuleHarness()
await harness.install(defineModule({name: "test"}))
expect(harness.services.has("test")).toBe(true)
```
