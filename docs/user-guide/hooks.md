# Hooks

Raiton expose deux familles de hooks :

| Famille | Déclaration | Portée |
|---|---|---|
| Hooks de cycle de vie | `scope.addHook(...)`, plugin, bridge `{hook: phase}` | Requête HTTP entière |
| Hooks d'artefacts | `@Hookable()` + `@HookFor(Target)` + `@Before/@After/@Around/@OnError` | Méthode de contrôleur ou de service `@Hookable` |

Les hooks d'artefacts sont **strictement observationnels** : ils ne peuvent pas
remplacer les arguments ni le résultat d'une méthode. Les valeurs retournées par
`@Before`, `@After` et `@Around` sont ignorées.

## Hooks de cycle de vie

Six phases sont disponibles et s'exécutent exactement une fois par requête
lorsqu'au moins un handler est enregistré :

| Phase | Moment |
|---|---|
| `onRequest` | Contexte créé, avant le routage et le parsing |
| `preParsing` | Après `onRequest`, avant le body parser (même remplacé) |
| `preHandler` | Route résolue et authentification passée, avant le handler |
| `onSend` | Statut et corps produits, avant l'écriture |
| `onResponse` | Après l'écriture, y compris 404, 405 et erreurs |
| `onError` | Après capture d'une erreur, avant la réponse d'erreur |

```ts
import {Plugin} from "raiton/framework"

@Plugin({name: "audit"})
export class AuditPlugin {
  setup(scope: any) {
    scope.addHook("onRequest", (ctx: any) => {
      ctx.state.startedAt = performance.now()
    })

    scope.addHook("onResponse", (ctx: any) => {
      console.log(ctx.state.matchedRoutePath, performance.now() - ctx.state.startedAt)
    }, {priority: 10})
  }
}
```

L'ordre est croissant par priorité (défaut `0`), puis stable par ordre
d'enregistrement. Les hooks de contrôleur et d'artefact ne s'exécutent ni sur un
cache hit, ni après un rejet d'authentification, de validation, 404 ou 405.

## Hooks d'artefacts

### Contrôleur

```ts
import {Controllable, Get, Hookable} from "raiton/framework"

@Controllable("/welcome")
@Hookable({
  include: ["greet"],
  exceptionPolicy: "propagate",
})
export class WelcomeController {
  @Get("/:name")
  greet(name: string) {
    return {message: `Hello ${name}`}
  }
}
```

### Classe de hooks

```ts
import {
  After,
  Around,
  Before,
  HookFor,
  OnError,
} from "raiton/framework"
import type {ArtifactHookContext} from "raiton/types"

@HookFor(WelcomeController, {priority: 10})
export class WelcomeControllerHook {
  @Before("greet", {priority: 0})
  before(ctx: ArtifactHookContext<WelcomeController, "greet">) {
    // `ctx.args` contient les arguments déjà validés et convertis.
    console.log(ctx.method, ctx.args)
  }

  @After("greet")
  after(ctx: ArtifactHookContext<WelcomeController, "greet">, result: unknown) {
    // Observation uniquement.
    console.log("result", result ?? ctx.result)
  }

  @Around("greet", {priority: 0})
  async around(ctx: ArtifactHookContext<WelcomeController, "greet">, next: () => Promise<unknown>) {
    const started = performance.now()
    try {
      await next()
    } finally {
      console.log(ctx.method, performance.now() - started)
    }
  }

  @OnError("greet")
  onError(ctx: ArtifactHookContext<WelcomeController, "greet">, error: unknown) {
    console.error(ctx.method, error)
  }
}
```

`@HookFor` enregistre la classe comme singleton injectable : elle peut injecter
des services sans créer de cycle au démarrage.

### Service

```ts
import {Hookable, Injectable} from "raiton/framework"
import {LifetimeEnum} from "@protorians/core"

@Injectable(LifetimeEnum.SINGLETON, "AuditService")
@Hookable()
export class AuditService {
  find(id: string) {
    return {id}
  }
}
```

Un hook de service reçoit `ctx.request` lorsqu'un HTTP est actif
(`AsyncLocalStorage`) et `undefined` dans un test ou un job, sans erreur.

## Ordre d'exécution

```text
Before (priorité croissante)
  Around (priorité croissante, premier = plus externe)
    méthode
  After (priorité décroissante)
OnError (si erreur, priorité croissante)
```

À priorité égale, l'ordre d'enregistrement au démarrage départage. Un `@Around`
doit appeler `next` exactement une fois ; sinon une erreur stable
`HOOK_AROUND_INVALID` est produite.

## Politique d'exception

Précédence :

```text
phase > classe de hooks (@HookFor) > méthode cible (@Hookable.methods) > classe cible (@Hookable) > propagate
```

- `propagate` : une `HttpException` ou `ThrowableResponse` interrompt la méthode.
- `ignore` : l'exception HTTP est journalisée en debug et l'exécution continue.
- Une erreur non HTTP est **toujours** propagée.
- Une exception de `@Around` est **toujours** propagée.
- Un `@OnError` qui retourne normalement préserve l'erreur d'origine ; lever une
  nouvelle erreur la remplace.

```ts
@HookFor(WelcomeController, {exceptionPolicy: "ignore"})
export class TolerantHook {
  @Before("greet")
  before() {
    throw new HttpException("ignored", 400) // ignorée, la méthode s'exécute
  }
}
```

## Bridge, packages et HMR

```ts
// artifacts.bridge.ts
import {defineArtifactBridge} from "raiton/core"

export default defineArtifactBridge({
  artifacts: [
    WelcomeController,
    {artifactHook: WelcomeControllerHook},
    {hook: "onRequest", handler: audit, name: "audit", priority: 10},
  ],
})
```

- `{hook: phase}` reste réservé aux hooks de cycle de vie.
- `{artifactHook: Classe}` déclare une classe `@HookFor(Target)`.
- Un fichier `*.hook.ts` n'est monté comme hook d'artefact que s'il contient
  `@HookFor`. `*.listener.ts` reste un listener existant.
- Le HMR remplace atomiquement une classe de hooks : une seule chaîne reste
  active. Un rechargement de la cible réapplique les hooks existants.

## CLI et diagnostic

```bash
raiton hooks list --json
raiton hooks check --json
```

Codes stables : `HOOK_TARGET_NOT_HOOKABLE`, `HOOK_METHOD_UNKNOWN`,
`HOOK_METHOD_UNSUPPORTED`, `HOOK_DUPLICATE`, `HOOK_PRIORITY_INVALID`,
`HOOK_AROUND_INVALID`.

Le manifeste expose `hooks.lifecycle`, `hooks.artifacts`, `hooks.diagnostics` et
les capacités du runtime (`AsyncLocalStorage`). Aucun argument ou résultat brut
n'est journalisé par défaut.

## Limites

- Méthodes statiques, getters, setters, générateurs et méthodes privées `#`
  exclues.
- Les méthodes héritées ne sont hookées que si `@Hookable({inherited: true})`.
- Aucun hook sur les sockets, MCP, GraphQL, schedulers, processors de files ou
  abonnés dans cette version.
- Aucun remplacement d'arguments ou de résultat.
- Une méthode sans hook n'est pas enveloppée : aucun wrapper, aucune allocation
  de contexte ni lookup de registre.

> **Navigation :** [← docs/](../README.md) | [← guide utilisateur](README.md)
