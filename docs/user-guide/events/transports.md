# Event transports

The `EventTransportInterface` makes transports interchangeable. A declared capability must actually be supported.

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

| Transport | Fan-out | Groups | Ordering | Delay | Replay | DLQ |
|---|---|---|---|---|---|---|
| `memory` | yes | no | key | yes | yes (bounded) | yes |
| `queue` | copies per subscriber | backend | none | depends on backend | no | depends on backend |
| `redis-streams` | yes | yes | key | no | yes | yes |
| `rabbitmq` | yes | yes | key | yes (republish) | no | yes |

## Memory

```ts
import {EventBusManager, MemoryEventTransport} from "raiton/core"

EventBusManager.current.registerTransport(
  "memory",
  new MemoryEventTransport("memory", {maxQueueSize: 1_000}),
)
```

The memory transport is intended for development, tests and the modular monolith. It is not durable and a warning is emitted in production.

## Adapting scheduler queues

`QueueEventTransport` reuses `QueueBackendInterface` and the scheduler's existing backends.

```ts
import {EventBusManager, QueueEventTransport} from "raiton/core"
import {MemoryQueueBackend} from "raiton/core/scheduler"

EventBusManager.current.registerTransport(
  "queue",
  new QueueEventTransport("queue", new MemoryQueueBackend()),
)
```

One queue per subscriber, one copy of the envelope per subscriber, `ack`/`nack` delegated to the backend. This is the progressive migration path from `@Task`.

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

Topology:

- one stream per event (`raiton:events:<name>`);
- one consumer group per subscriber (`group`);
- `XADD` on publication, `XREADGROUP` with `COUNT`/`BLOCK`;
- `XACK` after success, `XAUTOCLAIM` to recover pending messages after a crash;
- `XPENDING`/`XLEN` for lag;
- application-level DLQ per subscriber (`events.dlq`).

The `redis` package is imported lazily: it remains optional. Install it with `bun add redis`.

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

Topology: durable topic exchange `raiton.events`, routing key = event name, one durable queue per subscriber, bindings by pattern, DLX `raiton.events.dlx`, `prefetch` per consumer, manual `ack`/`nack`. The `amqplib` package is imported lazily. Install it with `bun add amqplib`.

## Custom transport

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

A subscriber chooses its transport with `@EventSubscriber({transport: "kafka"})`, otherwise `events.defaultTransport` applies. An unknown transport produces `EVENT_TRANSPORT_UNKNOWN`; a missing capability produces `EVENT_TRANSPORT_CAPABILITY` or `EVENT_ORDERING_UNSUPPORTED`.

## Compliance

Every transport must: accept a valid envelope, honor `ack`/`nack`, redeliver an unacknowledged message according to its policy, expose `connected` in `stats()`, not lose an acknowledged message, not execute an acknowledged message twice, honor its capabilities, close its resources, and never log sensitive payloads.
