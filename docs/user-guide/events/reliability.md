# Event reliability

The default semantics are **at-least-once**. A handler is considered successful only after it returns without an exception; the `ack` is then sent. `exactly-once` is not promised: side effects must be idempotent or protected by the idempotency store.

## Retries and backoff

```ts
@EventSubscriber({
  name: "user-events",
  retry: {
    attempts: 5,
    backoff: "exponential",
    baseDelayMs: 200,
    maxDelayMs: 30_000,
    jitter: true,
  },
  timeout: 5_000,
})
```

- `fixed`: `baseDelayMs`
- `linear`: `baseDelayMs * attempt`
- `exponential`: `baseDelayMs * 2^(attempt - 1)`
- `jitter`: random delay bounded by the computed delay
- ceiling: `maxDelayMs`

A timeout produces a traceable failure and follows the retry path. The handler receives an `AbortSignal` (`ctx.signal`).

## DLQ

```ts
@EventSubscriber({name: "user-events", dlq: true})
// ou une cible nommée
@EventSubscriber({name: "user-events", dlq: "user-events.dlq"})
```

After attempts are exhausted, the original envelope, the error, the subscriber, the attempts and the timestamp are retained. `dlq: false` explicitly discards the message with a metric.

```bash
raiton events dlq list
raiton events dlq retry <id> --dry-run
raiton events dlq retry <id>
raiton events dlq purge --subscriber user-events --yes
```

A replay republishes with a **new event identifier**: the consumer must therefore be idempotent if the side effect has already occurred.

## Idempotency

```ts
@EventSubscriber({name: "payments", idempotency: true})
```

The default key is `event.name:event.id:subscriber`. The interface is open to SQL stores:

```ts
interface IdempotencyStoreInterface {
  begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress">
  complete(key: string, ttlMs?: number): Promise<void>
  release(key: string): Promise<void>
}
```

`MemoryIdempotencyStore` is used for tests and single-process setups. `RedisIdempotencyStore` uses `SET NX PX` and the optional `redis` package.

## Ordering by key

```ts
@EventSubscriber({name: "account-events", orderingKey: "tenant-id", concurrency: 4})
```

`orderingKey` accepts `"event-id"`, `"correlation-id"`, `"tenant-id"`, a custom header name, or a function `(envelope) => string`. The dispatcher serializes messages with the same key; concurrency remains available for other keys. If the transport cannot guarantee ordering and the option is requested, the configuration is rejected with `EVENT_ORDERING_UNSUPPORTED`.

## Backpressure, concurrency and lease

`concurrency`, `prefetch` and `maxInFlight` are configurable per subscriber and globally. The transport does not exceed the configured capacity. For a long handler, `ctx.extendLease(ttlMs)` extends the lease when the transport supports it; otherwise, configure a timeout shorter than the lease.

## Outbox

```ts
EventBusManager.current.registerOutboxStore(new MemoryOutboxStore())
await bus.publish(InvoicePaid, payload, {outbox: true})
```

The relay (`events.outbox.enabled`) claims the entries, publishes, then marks them `sent` or `failed`. A crash between publication and marking can produce a duplicate, neutralized by idempotency on the consumer side. The framework provides the interface and a memory store; a SQL/ORM adapter remains to be written on the application side, in the same transaction as the business data.

```ts
interface OutboxStoreInterface {
  enqueue(record: OutboxRecord): Promise<void>
  claim(limit: number): Promise<OutboxRecord[]>
  markSent(id: string): Promise<void>
  markFailed(id: string, error: string): Promise<void>
}
```

## Graceful shutdown

`EventBusManager.stop()` stops new deliveries, closes subscriptions, drains in-flight handlers up to `events.shutdown.drainTimeoutMs`, then disconnects the transports. `RaitonThread.stop()` calls this drain before the HTTP drain. In worker mode, `SIGINT` and `SIGTERM` trigger the same path.

## Migration from `@Task`

1. Extract the payload into a `defineEvent()` contract.
2. Replace `@Task("name", {consume: true})` with `@EventSubscriber()` + `@OnEvent(contract)`.
3. Replace `SchedulerManager.current.enqueue("name", payload)` with `EventBus.publish(contract, payload)`.
4. Keep `@Scheduler` for cron and deferred tasks.
5. Enable idempotency for every side effect.
6. Enable the DLQ before production.

No automatic migration is performed: both mechanisms coexist.
