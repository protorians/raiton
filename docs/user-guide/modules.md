# Modules

> **Navigation :** [← architecture](architecture.md) | [agents →](agents.md)

Le noyau de modules fournit le contrat commun de l'écosystème Raiton : capabilities activables, adapters, cycle de vie, dépendances, santé et découverte de services.

## Déclarer un module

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

Un module peut aussi être une classe DI :

```ts
import {Module} from "raiton/framework"

@Module({name: "audit", capabilities: [{name: "trail", default: true}]})
export class AuditModule {
  setup(context) {}
  teardown(context) {}
  health() { return {status: "ok"} }
}
```

Les fichiers `*.module.ts` sont découverts par le scan. Ils sont aussi acceptés par le bridge et les packages auto-descriptifs.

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

Une capability est active par défaut uniquement si `default: true`. Une capability requise est activée automatiquement ; une sélection contradictoire échoue au démarrage.

## Cycle de vie

1. le scan ou le bridge enregistre le module ;
2. `RaitonThread` installe les modules après le montage des artefacts ;
3. l'adapteur est créé, puis `setup(context)` est appelé ;
4. les tokens `provides` sont exposés au locator ;
5. `health()` agrège l'état ;
6. `teardown()` et `adapter.close()` sont appelés à l'arrêt.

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
