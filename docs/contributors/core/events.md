# Event runtime (contributors)

The runtime lives in `source/core/events/`. It is opt-in, separate from the scheduler, and requires no mandatory broker dependency.

## File overview

| File | Role |
|---|---|
| `registry.ts` | Global contract registry (`name@version`) and source metadata |
| `metadata.ts` | Subscriber metadata, validation, global registry |
| `builder.ts` | `compileEventSubscriber`, contract discovery |
| `bus.ts` | Injectable `EventBus` facade |
| `manager.ts` | Transports, subscriptions, lifecycle, catalog, health |
| `dispatcher.ts` | Validation, middlewares, retries, idempotency, ordering, ack/nack, DLQ |
| `context.ts` | Envelope, correlation, size, `EventContext` |
| `pipeline.ts` | Deterministic middleware pipeline |
| `retry.ts` | Policies and backoff (injectable clock for tests) |
| `idempotency.ts` | In-memory and Redis stores |
| `dlq.ts` | Bounded, global in-memory DLQ |
| `outbox.ts` | In-memory store, relay |
| `correlation.ts` | `AsyncLocalStorage` HTTP → event → descendant |
| `health.ts` | `/health` check |
| `transports/*` | Interface, memory, queue, Redis Streams, RabbitMQ |

## Lifecycle

```text
RaitonThread.run()
  ├─ BridgeLoader.load()
  ├─ ControllerBuilder.scan()
  │    ├─ import des contrats *.event.ts
  │    ├─ compileEventSubscriber()
  │    └─ discovery des contrats
  ├─ BridgeLoader.mount()
  ├─ EventBusManager.start()
  ├─ runtimeServer.listen()
  └─ Readiness.markReady()
```

In introspection mode (`serve: false`, `events` not requested), `EventBusManager.start()` is not called: no broker is contacted. In worker mode (`serve: false, events: true`), consumers keep the process alive and signals are registered.

`RaitonThread.stop()` calls `EventBusManager.stop()` before the HTTP drain, then stops the scheduler and the DI.

## Scan, bridge and HMR

- `source/framework/artifacts.ts` adds `hmr:event` and `hmr:event-contract`. The `event` suffix was removed from `hmr:hook`: `*.event.ts` is a contract.
- `ArtifactKind` includes `"event"`; `classifyConstruct()` tests `EVENT_SUBSCRIBER` before `CONTAINER`.
- `mountArtifact(kind: "event")` calls `compileEventSubscriber`.
- `BridgeLoader.unmountArtifact` closes the subscription and invalidates the DI.
- `Artifacts.reloadEvent` recompiles the subscriber; `reloadEventContract` updates the registry and invalidates the manifest through the watcher.

## Metadata

Keys are `Symbol.for` so they stay readable across framework copies and separately compiled packages:

```ts
EVENT_CONTRACT: Symbol.for("raiton:event:contract")
EVENT_SUBSCRIBER: Symbol.for("raiton:event:subscriber")
EVENT_HANDLERS: Symbol.for("raiton:event:handlers")
```

The registries (contracts, subscribers, DLQ) are also stored on `globalThis` under symbols, so that a package and the host application share the same state.

## Tests

```bash
bun test tests/events.test.ts
bun test tests/events-discovery.test.ts
bun test tests/events-transports.test.ts
bun test tests/events-reliability.test.ts
bun test tests/events-multiruntime.test.ts
bun run bench:events --check
```

Parity tests run the same scenario on Bun, Node.js and Deno; a missing runtime is skipped locally, while CI installs all three. Redis/RabbitMQ tests are conditional: `RAITON_TEST_REDIS_URL` and `RAITON_TEST_AMQP_URL`, with the optional `redis` and `amqplib` packages installed. Without these variables, they are explicitly skipped.

## Guardrails

- No static import of `redis`, `amqplib` or any other broker.
- The "disabled" path must not instantiate any transport or subscription.
- The payload is never logged by default; errors expose code, field and action.
- The internal `@protorians/events-bus` bus remains reserved for server errors.
- No existing public export is removed.
