# Hooks runtime et artefacts

Deux implémentations coexistent, volontairement séparées.

## Cycle de vie — `source/core/hooks.ts`

`HookStore` contient des `LifecycleHookRegistration` triées à l'insertion par
priorité croissante puis ordre d'enregistrement. `run()` est une boucle sans
allocation sur le chemin chaud ; une phase vide coûte un `Map.get()`.

Le pipeline vit dans `source/core/application.ts` :

```text
onRequest → preParsing → middlewares/body parser → route → auth → preHandler
→ handler → onSend → reply.send → onResponse
```

`onError` est déclenché avant l'écriture d'une réponse d'erreur. Toutes les
écritures passent par `writeResponse()`, qui garantit :

- un seul `send` par requête ;
- `onSend` avant l'écriture ;
- `onResponse` dans un `finally`, y compris si le client a disparu ;
- les erreurs de `onSend`/`onResponse` sont journalisées, jamais réécrites.

## Artefacts — `source/core/artifact-hooks/`

| Fichier | Rôle |
|---|---|
| `metadata.ts` | Lecture/validation des métadonnées `Symbol.for` |
| `diagnostics.ts` | Codes `HOOK_*`, `ArtifactHookError` |
| `policy.ts` | `propagate`/`ignore`, précédence |
| `chain.ts` | Snapshot compilé Before/Around/After/OnError |
| `registry.ts` | Registre par application, priorités, doublons, HMR |
| `wrapper.ts` | Patch prototype + méthodes fléchées d'instance |
| `context.ts` | `AsyncLocalStorage` pour `ctx.request` |

### Intégration contrôleurs

`source/core/router/handler.ts` capture `chainFor(instance.constructor, method)`
à la compilation. Sans hooks, `hookChain` est `undefined` et la méthode est
appelée directement. La chaîne est invoquée après validation d'entrée et
collecte des arguments, avant validation de sortie.

### Intégration DI

`registry.apply()` :

1. compile/met à jour les chaînes en place ;
2. patche les prototypes des cibles non-contrôleurs ;
3. enregistre un `Injection.onInstance()` pour les propriétés fléchées.

Les contrôleurs ne sont jamais patchés : leur handler est le point unique
d'appel. Les wrappers préservent `this`, l'identité de l'instance et les
méthodes héritées (uniquement si `inherited: true`).

### Découverte et HMR

`ControllerBuilder.scan()` fait une pré-passe `*.hook.ts` avant de compiler les
contrôleurs. Le bridge monte `{artifactHook}` via `BridgeLoader.mountHooks()`
avant le scan. `Artifacts.reloadHook()` retire la classe par nom puis la remonte :
les définitions sont remplacées, jamais dupliquées. Un fichier supprimé appelle
`unloadHookFile()`.

### Manifeste et debug

`buildHooks()` projette `hooks.lifecycle`, `hooks.artifacts`,
`hooks.diagnostics` et les capacités. `HookChain` émet un step `hook` expurgé
(phase, cible, méthode, durée, résultat) et les métriques
`hook_executions_total`/`hook_duration_seconds` sans arguments ni résultat brut.

## Tests de référence

```bash
bun test tests/hooks-lifecycle.test.ts tests/hooks-artifact.test.ts
bun test tests
bunx tsc --noEmit -p tsconfig.json
raiton hooks list --json
raiton hooks check --json
```

> **Navigation :** [← core](README.md) | [← contributeurs](../README.md)
