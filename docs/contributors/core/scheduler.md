# Scheduler

**Files:** `source/core/scheduler/`
**Import:** `import { SchedulerManager, compileScheduler, parseCron, MemoryQueueBackend, RedisQueueBackend, RabbitMqQueueBackend } from "raiton/core"`

> **Navigation:** [← injection.md](injection.md) | [↑ core/](README.md) | [plugin-scope.md →](plugin-scope.md)

## Overview

The `core/scheduler/` module provides a declarative task scheduler. It relies on a singleton `SchedulerManager` that holds the compiled jobs, schedules them (cron, interval, timeout) and consumes queues through interchangeable backends.

```
core/scheduler/
├── cron.ts            → parseur cron pur + calcul du prochain run (timezone-aware)
├── duration.ts        → parseur de durées ("5s", "1h30m", …) vers millisecondes
├── metadata.ts        → registre des schedulers (getSchedulerMetadata, registerScheduler)
├── manager.ts         → SchedulerManager (cycle de vie, jobs, workers, contrôle)
├── builder.ts         → compileScheduler (résolution DI + enregistrement)
└── queue/
    ├── backend.ts     → BaseQueueBackend + MemoryQueueBackend
    ├── redis.backend.ts     → RedisQueueBackend (import paresseux de `redis`)
    └── rabbitmq.backend.ts  → RabbitMqQueueBackend (import paresseux de `amqplib`)
```

## Decorators → metadata

The decorators (`framework/decorators/scheduler.decorator.ts`) write the metadata onto the class prototype, the same way as sockets or MCP:

- `@Scheduler()` — marks the class, registers it in DI (`Injectable`) and in the registry
- `@Cron()`, `@Every()`, `@Timeout()`, `@Task()` — push a `JobMetaInterface` into `meta.jobs`

```typescript
interface JobMetaInterface {
  propertyKey: string
  name: string
  type: 'cron' | 'interval' | 'timeout' | 'task'
  cron?: string
  interval?: number
  delay?: number
  queue?: string
  options: TaskOptionsInterface
}
```

## `compileScheduler`

Compiles a decorated class into a job registered in the `SchedulerManager`.

```typescript
compileScheduler(SchedulerClass)
// 1. Lit les métadonnées (getSchedulerMetadata)
// 2. Ré-enregistre dans le registre (registerScheduler)
// 3. Résout l'instance via Injection.resolve(SchedulerClass)
// 4. SchedulerManager.register(name, instance, metadata.jobs)
```

Called by `ControllerBuilder.build()` for `*.scheduler.ts` artifacts, and by `Artifacts.reloadScheduler()` on HMR.

## `SchedulerManager`

Singleton (`SchedulerManager.current`) implementing `SchedulerControlInterface`.

### Lifecycle

- `register(name, instance, jobs)` — creates the `JobRuntime`s and adds them to `_jobs`
- `start()` — connects the backends, arms the timers, starts the workers
- `stop()` — clears the timers, waits for the workers, disconnects the backends

Startup is driven by `RaitonThread.run()` (after the artifact scan) and shutdown by `RaitonThread.stop()`.

### Scheduling

- **cron**: `armCron()` computes the next run via `parseCron(...).next()` then sets a self-rearming `setTimeout` (no drift)
- **interval**: `armInterval()` sets a self-rearming `setTimeout` of `interval` ms
- **timeout**: `armTimeout()` sets a single `setTimeout`

### Execution

- `dispatchNow()` applies the `singleton` guard (and `catchUp`)
- `runOnce()` handles counters, `retries`, `retryDelay` and `timeout`
- `consume()` loops `backend.dequeue()` for `consume: true` tasks, with `concurrency`

### Control

`dispatch()` / `trigger()` (in-process), `enqueue()` (queue), `pause()`, `resume()`, `cancel()`, `getJobs()`, `getJob()`, `has()`.

## Queue backends

`QueueBackendInterface` is the contract for a backend:

```typescript
interface QueueBackendInterface {
  readonly name: string
  connect(): Promise<void>
  disconnect(): Promise<void>
  enqueue(queue, message): Promise<string>
  dequeue(queue, options?): Promise<QueueMessageInterface[]>
  acknowledge(queue, receipt): Promise<void>
  reject(queue, receipt, requeue?): Promise<void>
  length(queue): Promise<number>
  purge(queue): Promise<void>
}
```

- `MemoryQueueBackend` (default) — in-memory lists, visibility timeout, blocking dequeue via polling
- `RedisQueueBackend` — `RPUSH` / `LMOVE` to a `:processing` list / `LREM`
- `RabbitMqQueueBackend` — `sendToQueue` / `get` + manual ack/nack

`registerBackend(name, backend)` and `mapQueue(queue, backendName)` let you route each queue to a backend. The `redis` and `amqplib` packages are imported lazily (`@ts-ignore`) and are only required if the corresponding backend is used.

---

[← injection.md](injection.md) | [↑ core/](README.md) | [plugin-scope.md →](plugin-scope.md)
