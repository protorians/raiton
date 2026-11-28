# Transports d'événements

L'interface `EventTransportInterface` rend les transports interchangeables. Une capacité déclarée doit être réellement supportée.

```ts
interface EventTransportCapabilities {
  fanout: boolean
  consumerGroups: boolean
  ordering: "none" | "key" | "global"
  delay: boolean
  replay: boolean
  deadLetter: boolean
  maxBatch?: number
}
```

| Transport | Fan-out | Groupes | Ordre | Délai | Replay | DLQ |
|---|---|---|---|---|---|---|
| `memory` | oui | non | clé | oui | oui (borné) | oui |
| `queue` | copies par abonné | backend | none | selon backend | non | selon backend |
| `redis-streams` | oui | oui | clé | non | oui | oui |
| `rabbitmq` | oui | oui | clé | oui (republish) | non | oui |

## Mémoire

```ts
import {EventBusManager, MemoryEventTransport} from "raiton/core"

EventBusManager.current.registerTransport(
  "memory",
  new MemoryEventTransport("memory", {maxQueueSize: 1_000}),
)
```

Le transport mémoire est destiné au développement, aux tests et au monolithe modulaire. Il n'est pas durable et un avertissement est émis en production.

## Adapter les files du scheduler

`QueueEventTransport` réutilise `QueueBackendInterface` et les backends existants du scheduler.

```ts
import {EventBusManager, QueueEventTransport} from "raiton/core"
import {MemoryQueueBackend} from "raiton/core/scheduler"

EventBusManager.current.registerTransport(
  "queue",
  new QueueEventTransport("queue", new MemoryQueueBackend()),
)
```

Une file par abonné, une copie de l'enveloppe par abonné, `ack`/`nack` délégués au backend. C'est le chemin de migration progressif depuis `@Task`.

## Redis Streams

```ts
export default {
  events: {
    defaultTransport: "redis",
    transports: {
      redis: {
        type: "redis-streams",
        urlEnv: "RAITON_REDIS_URL",
        prefix: "raiton:events:",
        streamMaxLength: 100_000,
      },
    },
  },
}
```

Topologie :

- un stream par événement (`raiton:events:<name>`) ;
- un consumer group par abonné (`group`) ;
- `XADD` à la publication, `XREADGROUP` avec `COUNT`/`BLOCK` ;
- `XACK` après succès, `XAUTOCLAIM` pour reprendre les pending après un crash ;
- `XPENDING`/`XLEN` pour le lag ;
- DLQ applicative par abonné (`events.dlq`).

Le paquet `redis` est importé paresseusement : il reste optionnel. Installez-le avec `bun add redis`.

## RabbitMQ

```ts
export default {
  events: {
    defaultTransport: "rabbitmq",
    transports: {
      rabbitmq: {
        type: "rabbitmq",
        urlEnv: "RAITON_AMQP_URL",
        exchange: "raiton.events",
      },
    },
  },
}
```

Topologie : exchange topic durable `raiton.events`, routing key = nom d'événement, une queue durable par abonné, bindings par motif, DLX `raiton.events.dlx`, `prefetch` par consommateur, `ack`/`nack` manuels. Le paquet `amqplib` est importé paresseusement. Installez-le avec `bun add amqplib`.

## Transport custom

```ts
import type {EventTransportInterface} from "raiton/types"

export class KafkaEventTransport implements EventTransportInterface {
  readonly name = "kafka"
  readonly capabilities = {
    fanout: true,
    consumerGroups: true,
    ordering: "key" as const,
    delay: false,
    replay: true,
    deadLetter: true,
  }
  // connect, disconnect, publish, subscribe, ack, nack, stats…
}

EventBusManager.current.registerTransport("kafka", new KafkaEventTransport(/* … */))
```

Un abonné choisit son transport avec `@EventSubscriber({transport: "kafka"})`, sinon `events.defaultTransport` s'applique. Un transport inconnu produit `EVENT_TRANSPORT_UNKNOWN`; une capacité manquante produit `EVENT_TRANSPORT_CAPABILITY` ou `EVENT_ORDERING_UNSUPPORTED`.

## Conformité

Tout transport doit : accepter une enveloppe valide, respecter `ack`/`nack`, redélivrer un message non acquitté selon sa politique, exposer `connected` dans `stats()`, ne pas perdre un message acquitté, ne pas exécuter deux fois un message acquitté, respecter ses capacités, fermer ses ressources et ne jamais journaliser de payload sensible.
