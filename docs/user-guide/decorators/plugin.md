# Plugin

> **Navigation :** [← event](event.md) | [↑ decorators/](README.md)

`@Plugin()` déclare une classe comme plugin Raiton réutilisable.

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

Le nom est optionnel ; le nom de classe est utilisé par défaut. Chaque plugin
possède une identité unique qui évite un double montage.

## Pourquoi utilisé

- regrouper des routes, middlewares et hooks dans une unité réutilisable ;
- injecter des services dans le plugin comme dans n’importe quel artifact ;
- découvrir le plugin automatiquement grâce au suffixe `.plugin.ts` ;
- le publier dans un package ou le déclarer dans `artifacts.bridge.ts`.

## Exemple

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

Le fichier `source/plugins/metrics.plugin.ts` est monté par le scan. Il peut
aussi être enregistré explicitement :

```typescript
app.register(MetricsPlugin)
```

## Règles

- la classe doit exposer une méthode `setup(scope)` ;
- la classe est enregistrée comme singleton dans le conteneur ;
- `@Plugin()` remplace `@Injectable()` sur la classe du plugin ;
- le suffixe d’artifact dédié est `.plugin.ts` (ou `.plugin.js` compilé) ;
- un plugin déjà monté n’est pas réinstallé une seconde fois.

## Découverte

| Emplacement | Comportement |
|---|---|
| `*.plugin.ts` dans `rootDir` | Découvert et monté par le scan |
| `app.register(MonPlugin)` | Monté au bootstrap |
| `{ plugin: MonPlugin }` dans `artifacts.bridge.ts` | Monté par le bridge |
| `package.json#raiton.artifacts` | Découvert dans une dépendance directe |

---

[← event](event.md) | [↑ decorators/](README.md)
