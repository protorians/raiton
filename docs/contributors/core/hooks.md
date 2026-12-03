# Runtime hooks and artifacts

Two implementations coexist, intentionally kept separate.

## Lifecycle — `source/core/hooks.ts`

`HookStore` contains `LifecycleHookRegistration` entries sorted on insertion by
ascending priority then registration order. `run()` is a loop with no
allocation on the hot path; an empty phase costs a `Map.get()`.

The pipeline lives in `source/core/application.ts`:

```text
onRequest → preParsing → middlewares/body parser → route → auth → preHandler
→ handler → onSend → reply.send → onResponse
```

`onError` is triggered before an error response is written. All writes go
through `writeResponse()`, which guarantees:

- a single `send` per request;
- `onSend` before writing;
- `onResponse` in a `finally`, including if the client has gone away;
- errors from `onSend`/`onResponse` are logged, never rewritten.

## Artifacts — `source/core/artifact-hooks/`

| File | Role |
|---|---|
| `metadata.ts` | Reading/validation of `Symbol.for` metadata |
| `diagnostics.ts` | `HOOK_*` codes, `ArtifactHookError` |
| `policy.ts` | `propagate`/`ignore`, precedence |
| `chain.ts` | Compiled Before/Around/After/OnError snapshot |
| `registry.ts` | Per-application registry, priorities, duplicates, HMR |
| `wrapper.ts` | Prototype patch + instance arrow methods |
| `context.ts` | `AsyncLocalStorage` for `ctx.request` |

### Controller integration

`source/core/router/handler.ts` captures `chainFor(instance.constructor, method)`
at compile time. Without hooks, `hookChain` is `undefined` and the method is
called directly. The chain is invoked after input validation and argument
collection, before output validation.

### DI integration

`registry.apply()`:

1. compiles/updates chains in place;
2. patches the prototypes of non-controller targets;
3. registers an `Injection.onInstance()` for arrow properties.

Controllers are never patched: their handler is the single call point. Wrappers
preserve `this`, instance identity and inherited methods (only if
`inherited: true`).

### Discovery and HMR

`ControllerBuilder.scan()` performs a `*.hook.ts` pre-pass before compiling
controllers. The bridge mounts `{artifactHook}` via `BridgeLoader.mountHooks()`
before the scan. `Artifacts.reloadHook()` removes the class by name then re-mounts
it: definitions are replaced, never duplicated. A deleted file calls
`unloadHookFile()`.

### Manifest and debug

`buildHooks()` projects `hooks.lifecycle`, `hooks.artifacts`,
`hooks.diagnostics` and the capabilities. `HookChain` emits a redacted `hook`
step (phase, target, method, duration, result) and the
`hook_executions_total`/`hook_duration_seconds` metrics without arguments or raw
result.

## Reference tests

```bash
bun test tests/hooks-lifecycle.test.ts tests/hooks-artifact.test.ts
bun test tests
bunx tsc --noEmit -p tsconfig.json
raiton hooks list --json
raiton hooks check --json
```

> **Navigation:** [← core](README.md) | [← contributors](../README.md)
