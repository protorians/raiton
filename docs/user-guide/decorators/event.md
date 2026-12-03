# `@EventSubscriber` and `@OnEvent`

`@EventSubscriber()` declares a DI singleton that groups handlers. `@OnEvent()` binds a method to a contract (full typing) or to a name/`name@version`.

```ts
import {EventSubscriber, OnEvent} from "raiton/framework"
import type {EventContextInterface} from "raiton/types"
import {UserCreated, type UserCreatedPayload} from "../events/user-created.event"

@EventSubscriber({
  name: "user-events",
  transport: "memory",
  queue: "user-events",
  concurrency: 4,
  prefetch: 10,
  maxInFlight: 20,
  retry: {attempts: 3, backoff: "exponential", baseDelayMs: 200},
  dlq: true,
  idempotency: true,
})
export class UserEventsSubscriber {
  @OnEvent(UserCreated)
  async created(ctx: EventContextInterface<UserCreatedPayload>) {
    await this.notifications.welcome(ctx.payload.userId)
  }

  @OnEvent("user.deleted")
  async deleted(ctx: EventContextInterface<{userId: string}>) {
    await this.notifications.cleanup(ctx.payload.userId)
  }
}
```

## Subscriber options

| Option | Default | Role |
|---|---|---|
| `name` | class name | Unique name, collisions are reported |
| `transport` | `events.defaultTransport` | Transport used |
| `queue` | `name` | Stable queue |
| `group` | — | Consumer group |
| `concurrency` | `1` | Simultaneous handlers |
| `prefetch` | `10` | Preloaded messages |
| `maxInFlight` | `100` | Cap on in-flight messages |
| `retry` | global config | Retry policy |
| `timeout` | — | Handler timeout |
| `dlq` | global config | `true`, target name or `false` |
| `idempotency` | global config | `true` or `{ttlMs, store}` |
| `orderingKey` | — | Ordering by key |
| `ack` | `"auto"` | `"auto"` or `"manual"` |
| `broadcast` | `false` | One copy per instance |
| `enabled` | `true` | Active subscription |

Method options override class options:

```ts
@OnEvent(OrderPaid, {timeout: 1_000, priority: 10})
async onPaid(ctx: EventContextInterface<OrderPaidPayload>) { … }
```

`priority` orders the handlers of the same event (ascending, then declaration order). `filter` receives the envelope and can ignore a message.

## Handler context

```ts
interface EventContextInterface<T> {
  readonly id: string
  readonly name: string
  readonly version: number
  readonly payload: T
  readonly envelope: EventEnvelope<T>
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly attempt: number
  readonly subscriber: string
  readonly transport: string
  readonly receivedAt: Date
  readonly signal: AbortSignal

  ack(): Promise<void>
  nack(options?: {requeue?: boolean; delayMs?: number; reason?: string; deadLetter?: boolean}): Promise<void>
  extendLease(ttlMs: number): Promise<void>
  publish(event, payload, options?): Promise<PublishReceipt>
  readonly logger: Logger
}
```

In `ack: "auto"` mode (the default), the dispatcher acknowledges after the handler returns. In `manual` mode, the handler itself calls `ctx.ack()` or `ctx.nack()`.

## Discovery

- `*.subscriber.ts`, `*.consumer.ts`, `*.event-handler.ts`, `*.projector.ts` → subscriber.
- `*.event.ts`, `*.event-contract.ts` → contract.
- `*.listener.ts` remains a hook.
- A subscriber without a handler produces `EVENT_SUBSCRIBER_EMPTY` at startup.
- Two handlers for the same event and the same method produce `EVENT_HANDLER_DUPLICATE`.
- Two classes with the same name produce `EVENT_SUBSCRIBER_DUPLICATE`.

## Test without a broker

```ts
import {createEventHarness} from "raiton/events/testing"
import {UserCreated} from "../source/events/user-created.event"
import {UserEventsSubscriber} from "../source/subscribers/user-events.subscriber"

const harness = createEventHarness({subscribers: [UserEventsSubscriber]})
await harness.publish(UserCreated, {userId: "u1", email: "a@b.com"})
await harness.drain()

expect(harness.handled("user.created")).toHaveLength(1)
expect(harness.dlq()).toHaveLength(0)
await harness.stop()
```
