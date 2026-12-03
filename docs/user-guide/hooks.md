# Hooks

Raiton exposes two families of hooks:

| Family | Declaration | Scope |
|---|---|---|
| Lifecycle hooks | `scope.addHook(...)`, plugin, bridge `{hook: phase}` | Entire HTTP request |
| Artifact hooks | `@Hookable()` + `@HookFor(Target)` + `@Before/@After/@Around/@OnError` | Controller or `@Hookable` service method |

Artifact hooks are **strictly observational**: they cannot replace a method's
arguments or result. Values returned by
`@Before`, `@After` and `@Around` are ignored.

## Lifecycle hooks

Six phases are available and run exactly once per request
when at least one handler is registered:

| Phase | Moment |
|---|---|
| `onRequest` | Context created, before routing and parsing |
| `preParsing` | After `onRequest`, before the body parser (even if replaced) |
| `preHandler` | Route resolved and authentication passed, before the handler |
| `onSend` | Status and body produced, before writing |
| `onResponse` | After writing, including 404, 405 and errors |
| `onError` | After an error is caught, before the error response |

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

Order is ascending by priority (default `0`), then stable by registration
order. Controller and artifact hooks do not run on a
cache hit, nor after an authentication, validation, 404 or 405 rejection.

## Artifact hooks

### Controller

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

### Hook class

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

`@HookFor` registers the class as an injectable singleton: it can inject
services without creating a startup cycle.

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

A service hook receives `ctx.request` when an HTTP request is active
(`AsyncLocalStorage`) and `undefined` in a test or a job, without error.

## Execution order

```text
Before (priorité croissante)
  Around (priorité croissante, premier = plus externe)
    méthode
  After (priorité décroissante)
OnError (si erreur, priorité croissante)
```

At equal priority, registration order at startup breaks the tie. An `@Around`
must call `next` exactly once; otherwise a stable
`HOOK_AROUND_INVALID` error is produced.

## Exception policy

Precedence:

```text
phase > classe de hooks (@HookFor) > méthode cible (@Hookable.methods) > classe cible (@Hookable) > propagate
```

- `propagate`: an `HttpException` or `ThrowableResponse` interrupts the method.
- `ignore`: the HTTP exception is logged at debug level and execution continues.
- A non-HTTP error is **always** propagated.
- An exception from `@Around` is **always** propagated.
- An `@OnError` that returns normally preserves the original error; throwing a
  new error replaces it.

```ts
@HookFor(WelcomeController, {exceptionPolicy: "ignore"})
export class TolerantHook {
  @Before("greet")
  before() {
    throw new HttpException("ignored", 400) // ignorée, la méthode s'exécute
  }
}
```

## Bridge, packages and HMR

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

- `{hook: phase}` remains reserved for lifecycle hooks.
- `{artifactHook: Class}` declares a `@HookFor(Target)` class.
- A `*.hook.ts` file is only mounted as an artifact hook if it contains
  `@HookFor`. `*.listener.ts` remains an existing listener.
- HMR atomically replaces a hook class: a single chain remains
  active. Reloading the target reapplies existing hooks.

## CLI and diagnostics

```bash
raiton hooks list --json
raiton hooks check --json
```

Stable codes: `HOOK_TARGET_NOT_HOOKABLE`, `HOOK_METHOD_UNKNOWN`,
`HOOK_METHOD_UNSUPPORTED`, `HOOK_DUPLICATE`, `HOOK_PRIORITY_INVALID`,
`HOOK_AROUND_INVALID`.

The manifest exposes `hooks.lifecycle`, `hooks.artifacts`, `hooks.diagnostics` and
the runtime capabilities (`AsyncLocalStorage`). No raw argument or result
is logged by default.

## Limitations

- Static methods, getters, setters, generators and private `#` methods
  are excluded.
- Inherited methods are only hooked if `@Hookable({inherited: true})`.
- No hooks on sockets, MCP, GraphQL, schedulers, queue processors or
  subscribers in this version.
- No replacement of arguments or result.
- A method without hooks is not wrapped: no wrapper, no context allocation
  or registry lookup.

> **Navigation:** [← docs/](../README.md) | [← user guide](README.md)
