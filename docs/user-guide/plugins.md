# Plugins

> **Navigation :** [← injection](injection.md) | [cli →](cli.md)

Les plugins servent à brancher des fonctionnalités réutilisables à l’échelle de l’application.

## Fonctionnalités couvertes

- [body-parser.md](body-parser.md)
- [security.md](security.md)
- [openapi/README.md](openapi/README.md)
- [mcp.md](mcp.md) (plugin optionnel `mcpPlugin()`)

## Vue d’ensemble

Le plus souvent, un projet active :
- le body parser pour lire les requêtes
- les sécurités HTTP de base
- OpenAPI pour documenter l’API

Les plugins sont utiles quand vous voulez :
- centraliser une configuration
- activer une brique une seule fois au bootstrap
- éviter de répéter la même initialisation dans plusieurs contrôleurs

## Pourquoi utilisé

- brancher des comportements transverses sans surcharger les contrôleurs
- garder le bootstrap lisible
- réutiliser une configuration entre plusieurs applications

## Comment l’utiliser

- installez d’abord le plugin concerné
- enregistrez-le au démarrage de l’application
- gardez les effets de bord au plus près du bootstrap

## Exemple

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

## Plugins par décorateur

Un plugin peut être une classe décorée avec `@Plugin()`. La classe devient un
singleton injectable : elle reçoit ses dépendances comme un service et expose sa
logique de montage dans `setup(scope)`.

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

Le suffixe **`.plugin.ts`** est un artifact dédié : le scan le découvre et monte
le plugin automatiquement, sans entrée dans `main.ts`. Le même plugin peut être
consommé explicitement :

```typescript
import { AuditPlugin } from "./plugins/audit.plugin.ts"

app.register(AuditPlugin)
```

Il peut aussi être déclaré dans `artifacts.bridge.ts`, ou exporté par un package
auto-descriptif :

```typescript
export default defineArtifactBridge({
  artifacts: [
    AuditPlugin,                       // classe décorée
    "./plugins/audit.plugin.ts",       // module conventionnel
    { plugin: AuditPlugin },           // descripteur explicite
  ],
})
```

Le nom passé à `@Plugin({ name })` sert d’identité unique. Un plugin déjà monté
n’est pas réinstallé ; le manifeste, `raiton artifact` et les surfaces de debug
exposent son origine (`scan`, `bridge` ou `package`).

## Avantages

- réutilisable
- lisible
- facile à brancher au démarrage
- limite les répétitions

## Inconvénients

- une mauvaise composition peut rendre le bootstrap trop chargé
- trop de plugins peut masquer la logique réelle du démarrage

---

[← injection](injection.md) | [cli →](cli.md)
