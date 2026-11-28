# `@EventSubscriber` et `@OnEvent`

`@EventSubscriber()` déclare un singleton DI qui regroupe des handlers. `@OnEvent()` lie une méthode à un contrat (typage complet) ou à un nom/`name@version`.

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

## Options d'abonné

| Option | Défaut | Rôle |
|---|---|---|
| `name` | nom de classe | Nom unique, collision signalée |
| `transport` | `events.defaultTransport` | Transport utilisé |
| `queue` | `name` | File stable |
| `group` | — | Consumer group |
| `concurrency` | `1` | Handlers simultanés |
| `prefetch` | `10` | Messages préchargés |
| `maxInFlight` | `100` | Plafond de messages en vol |
| `retry` | config globale | Politique de retry |
| `timeout` | — | Timeout du handler |
| `dlq` | config globale | `true`, nom de cible ou `false` |
| `idempotency` | config globale | `true` ou `{ttlMs, store}` |
| `orderingKey` | — | Ordre par clé |
| `ack` | `"auto"` | `"auto"` ou `"manual"` |
| `broadcast` | `false` | Une copie par instance |
| `enabled` | `true` | Abonnement actif |

Les options de méthode surchargent les options de classe :

```ts
@OnEvent(OrderPaid, {timeout: 1_000, priority: 10})
async onPaid(ctx: EventContextInterface<OrderPaidPayload>) { … }
```

`priority` ordonne les handlers d'un même événement (croissant, puis ordre de déclaration). `filter` reçoit l'enveloppe et peut ignorer un message.

## Contexte de handler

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

En mode `ack: "auto"` (défaut), le dispatcher acquitte après le retour du handler. En mode `manual`, le handler appelle lui-même `ctx.ack()` ou `ctx.nack()`.

## Découverte

- `*.subscriber.ts`, `*.consumer.ts`, `*.event-handler.ts`, `*.projector.ts` → abonné.
- `*.event.ts`, `*.event-contract.ts` → contrat.
- `*.listener.ts` reste un hook.
- Un abonné sans handler produit `EVENT_SUBSCRIBER_EMPTY` au démarrage.
- Deux handlers pour le même événement et la même méthode produisent `EVENT_HANDLER_DUPLICATE`.
- Deux classes avec le même nom produisent `EVENT_SUBSCRIBER_DUPLICATE`.

## Test sans broker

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
