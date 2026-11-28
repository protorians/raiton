# Runtime événementiel

Raiton fournit un runtime événementiel opt-in pour découpler les modules, distribuer des événements entre processus et fiabiliser les traitements. Il est distinct du [scheduler](../scheduler.md) : le scheduler gère le temps (cron, délais, jobs), le runtime événementiel gère les événements métier.

- **Sans broker** : le transport mémoire suffit en développement, en test et dans un monolithe modulaire.
- **Sans abonné, sans contrat** : aucun transport n'est connecté, aucune allocation n'est faite sur le chemin chaud.
- **At-least-once** : les handlers doivent être idempotents ou utiliser le store d'idempotence. `exactly-once` n'est pas promis.
- **Multi-runtime** : le même scénario (publication, dérivation, idempotence, DLQ) est testé sur Bun, Node.js et Deno.
- **Schema-first** : un contrat TypeBox alimente la validation runtime, les types TypeScript, le manifeste et AsyncAPI.

## Démarrage rapide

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

Un abonné est un singleton DI. Les fichiers `*.event.ts` sont des contrats, `*.subscriber.ts`, `*.consumer.ts`, `*.event-handler.ts` et `*.projector.ts` sont des abonnés. Ils sont découverts par le scan, montés par `artifacts.bridge.ts` et rechargés à chaud en développement.

## Configuration

Toutes les options sont optionnelles. Le runtime ne s'active réellement que si un abonné existe.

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

Variables d'environnement : `RAITON_EVENTS_ENABLED`, `RAITON_EVENTS_TRANSPORT`, `RAITON_EVENTS_CONCURRENCY`, `RAITON_EVENTS_PAYLOAD_LIMIT`, `RAITON_EVENTS_DLQ`, `RAITON_REDIS_URL`, `RAITON_AMQP_URL`. Les URLs ne sont jamais publiées dans le manifeste.

## Publication

```ts
const bus = EventBus.current // façade injectable

await bus.publish(UserCreated, payload)
await bus.publishByName("user.created", payload)
await bus.publishEnvelope(envelope)
await bus.publishMany([{event: UserCreated, payload: one}, {event: UserCreated, payload: two}])
await bus.publishLater(UserCreated, payload, 5_000) // transport mémoire ou RabbitMQ
await bus.publishLocal(UserCreated, payload)       // strictement in-process
```

- Le payload est validé **avant** le transport.
- Une publication sans abonné est acceptée et comptée.
- Depuis HTTP, `requestId` devient le `correlationId` par défaut.
- Depuis un handler, `correlationId` est conservé et `causationId` référence l'événement parent.
- `publish({outbox: true})` écrit dans l'outbox configuré au lieu de publier immédiatement.

## Worker sans HTTP

```bash
raiton start --worker
```

Le runtime démarre après le scan et le montage, se déclare ready, écoute `SIGINT`/`SIGTERM` et s'arrête proprement sans serveur HTTP. L'introspection (`raiton inspect`, `raiton events list`) ne démarre aucun consommateur et ne contacte aucun broker.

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

Toutes les commandes acceptent `--json` : un seul document JSON sur stdout, les logs restent sur stderr, les codes de sortie sont stables.

## Pages liées

- [contracts.md](contracts.md) — contrats, enveloppe, versioning.
- [transports.md](transports.md) — mémoire, queue, Redis Streams, RabbitMQ, transports custom.
- [reliability.md](reliability.md) — retries, DLQ, idempotence, ordre, outbox, shutdown.
- [../decorators/event.md](../decorators/event.md) — `@EventSubscriber` et `@OnEvent`.
