# Event runtime

Raiton provides an opt-in event runtime to decouple modules, distribute events between processes, and make processing reliable. It is distinct from the [scheduler](../scheduler.md): the scheduler manages time (cron, delays, jobs), while the event runtime manages business events.

- **Without a broker**: the memory transport is enough in development, in tests, and in a modular monolith.
- **Without a subscriber, without a contract**: no transport is connected, no allocation is made on the hot path.
- **At-least-once**: handlers must be idempotent or use the idempotency store. `exactly-once` is not promised.
- **Multi-runtime**: the same scenario (publication, derivation, idempotency, DLQ) is tested on Bun, Node.js and Deno.
- **Schema-first**: a TypeBox contract feeds runtime validation, TypeScript types, the manifest and AsyncAPI.

## Quick start

```ts
// source/events/user-created.event.ts
import {defineEvent, t} from "raiton/contracts"
import type {EventPayload} from "raiton/types"

export const UserCreated = defineEvent({
  name: "user.created",
  version: 1,
  description: "Un utilisateur vient d'être créé",
  payload: t.object({
    userId: t.string().min(1),
    email: t.string().email(),
  }),
})

export type UserCreatedPayload = EventPayload<typeof UserCreated>
```

```ts
// source/subscribers/user-events.subscriber.ts
import {EventSubscriber, OnEvent} from "raiton/framework"
import type {EventContextInterface, EventPayload} from "raiton/types"
import {UserCreated} from "../events/user-created.event"

@EventSubscriber({name: "user-events"})
export class UserEventsSubscriber {
  @OnEvent(UserCreated)
  async created(ctx: EventContextInterface<EventPayload<typeof UserCreated>>) {
    await sendWelcomeEmail(ctx.payload.email)
  }
}
```

```ts
// dans un contrôleur ou un service
import {EventBus} from "raiton/core"
import {UserCreated} from "../events/user-created.event"

constructor(private readonly events: EventBus) {}

async create(input: CreateUser) {
  const user = await this.users.create(input)
  await this.events.publish(UserCreated, {userId: user.id, email: user.email})
  return user
}
```

A subscriber is a DI singleton. `*.event.ts` files are contracts; `*.subscriber.ts`, `*.consumer.ts`, `*.event-handler.ts` and `*.projector.ts` files are subscribers. They are discovered by the scan, mounted by `artifacts.bridge.ts`, and hot-reloaded in development.

## Configuration

All options are optional. The runtime only really activates when a subscriber exists.

```ts
// raiton.config.ts
export default {
  rootDir: "./source",
  events: {
    enabled: true,
    defaultTransport: "memory",
    serviceName: "user-service",
    payloadLimitBytes: 1_048_576,
    retry: {attempts: 3, backoff: "exponential", baseDelayMs: 200, maxDelayMs: 30_000, jitter: true},
    dlq: {enabled: true},
    idempotency: {enabled: false, ttlMs: 86_400_000},
    outbox: {enabled: false, intervalMs: 1_000, batchSize: 100},
    shutdown: {drainTimeoutMs: 15_000},
    transports: {
      redis: {type: "redis-streams", urlEnv: "RAITON_REDIS_URL", prefix: "raiton:events:"},
      rabbitmq: {type: "rabbitmq", urlEnv: "RAITON_AMQP_URL", exchange: "raiton.events"},
    },
  },
}
```

Environment variables: `RAITON_EVENTS_ENABLED`, `RAITON_EVENTS_TRANSPORT`, `RAITON_EVENTS_CONCURRENCY`, `RAITON_EVENTS_PAYLOAD_LIMIT`, `RAITON_EVENTS_DLQ`, `RAITON_REDIS_URL`, `RAITON_AMQP_URL`. URLs are never published in the manifest.

## Publishing

```ts
const bus = EventBus.current // façade injectable

await bus.publish(UserCreated, payload)
await bus.publishByName("user.created", payload)
await bus.publishEnvelope(envelope)
await bus.publishMany([{event: UserCreated, payload: one}, {event: UserCreated, payload: two}])
await bus.publishLater(UserCreated, payload, 5_000) // transport mémoire ou RabbitMQ
await bus.publishLocal(UserCreated, payload)       // strictement in-process
```

- The payload is validated **before** the transport.
- A publication without a subscriber is accepted and counted.
- From HTTP, `requestId` becomes the default `correlationId`.
- From a handler, `correlationId` is preserved and `causationId` references the parent event.
- `publish({outbox: true})` writes to the configured outbox instead of publishing immediately.

## Worker without HTTP

```bash
raiton start --worker
```

The runtime starts after the scan and mounting, declares itself ready, listens for `SIGINT`/`SIGTERM`, and shuts down cleanly without an HTTP server. Introspection (`raiton inspect`, `raiton events list`) starts no consumer and contacts no broker.

## CLI

```bash
raiton events list --json
raiton events inspect user.created
raiton events graph
raiton events publish user.created --payload '{"userId":"u1","email":"a@b.com"}' --dry-run
raiton events tail --filter 'user.*' --limit 20
raiton events dlq list
raiton events dlq retry <id>
raiton events dlq purge --yes
raiton events check --baseline raiton.manifest.json
raiton events asyncapi --out asyncapi.json
```

All commands accept `--json`: a single JSON document on stdout, logs stay on stderr, exit codes are stable.

## Related pages

- [contracts.md](contracts.md) — contracts, envelope, versioning.
- [transports.md](transports.md) — memory, queue, Redis Streams, RabbitMQ, custom transports.
- [reliability.md](reliability.md) — retries, DLQ, idempotency, ordering, outbox, shutdown.
- [../decorators/event.md](../decorators/event.md) — `@EventSubscriber` and `@OnEvent`.
