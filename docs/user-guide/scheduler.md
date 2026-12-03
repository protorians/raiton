# Scheduler (scheduled tasks and queues)

> **Navigation:** [← mcp](mcp.md) | [types →](types.md)

Raiton provides a built-in **task scheduler**, described with decorators, to run tasks at a regular interval, at a fixed time (cron), or through **queues** (memory, Redis, RabbitMQ…).

## What is it

The scheduler lets you:

- schedule **cron** (`@Cron`), **periodic** (`@Every`), or **delayed** (`@Timeout`) jobs
- declare **named tasks** (`@Task`) that can be run on demand
- distribute and consume these tasks through a pluggable **queue**
- benefit from the same artifact discovery, HMR, and dependency injection as the rest of the framework

## Why use it

- run recurring work: cleanup, synchronization, reports, aggregation
- decouple producing a job from executing it (producer / consumer)
- spread the load across several instances by plugging in Redis or RabbitMQ
- keep a declarative, typed API with no external dependency by default

## How to use it

1. Create an artifact file `*.scheduler.ts` (or `*.task.ts`, `*.cron.ts`, `*.job.ts`)
2. Declare a class with `@Scheduler()`
3. Add methods with `@Cron`, `@Every`, `@Timeout`, or `@Task`
4. The scheduler starts automatically when the application starts

## Example

```typescript
import { Scheduler, Cron, Every, Task } from "raiton/framework"
import type { TaskContextInterface } from "raiton/types"

@Scheduler({ name: "maintenance", queue: "default" })
export class MaintenanceScheduler {
  @Cron("0 3 * * *", { name: "daily-cleanup", timezone: "Europe/Paris" })
  async cleanup(ctx: TaskContextInterface) {
    // exécuté chaque jour à 03:00 (heure de Paris)
  }

  @Every("5m", { name: "heartbeat", immediate: true })
  async heartbeat() {
    // exécuté immédiatement, puis toutes les 5 minutes
  }

  @Timeout("30s", { name: "warmup" })
  async warmup() {
    // exécuté une seule fois, 30 secondes après le démarrage
  }

  @Task("email:welcome", { queue: "emails", consume: true, retries: 3, concurrency: 5 })
  async welcome(ctx: TaskContextInterface<{ to: string }>) {
    // tâche nommée, consommée depuis la file "emails"
  }
}
```

No additional registration is required: the scanner detects the artifact, compiles the class, and registers the jobs in the `SchedulerManager`.

## Named tasks

A `@Task("name")` method is a task you can trigger in several ways:

### Immediate execution (in-process)

```typescript
import { SchedulerManager } from "raiton/core"

const result = await SchedulerManager.current.dispatch("email:welcome", { to: "a@b.c" })
```

### Enqueueing

```typescript
await SchedulerManager.current.enqueue("email:welcome", { to: "a@b.c" }, { priority: "high" })
```

The message is pushed onto the associated queue (here `"emails"`). If the task has `consume: true`, a worker picks it up automatically in the process; otherwise, any other process connected to the same backend will process it.

### Alias

- `trigger(name, payload)` is equivalent to `dispatch(name, payload)`

## Task options

All options are optional and available on `@Cron`, `@Every`, `@Timeout`, and `@Task`:

| Option | Default | Description |
|---|---|---|
| `name` | derived | Unique job name |
| `queue` | `"default"` | Target queue |
| `timezone` | `"UTC"` | Time zone for cron expressions |
| `singleton` | `true` | Prevents two simultaneous runs of the same job |
| `concurrency` | `1` | Number of messages consumed in parallel (workers) |
| `retries` | `0` | Number of retries after a failure |
| `retryDelay` | `0` | Delay between attempts (ms or `(attempt) => ms`) |
| `timeout` | — | Max delay (ms) before the run fails |
| `catchUp` | `false` | Replays a missed tick after a run in progress |
| `enabled` | `true` | Enables or disables the job |
| `consume` | `false` | Consumes the queue as a worker |
| `immediate` | `false` | (`@Every` only) runs once at startup |
| `priority` | `"normal"` | Message priority (`lowest` to `highest`) |
| `data` | — | Static data passed to the context |

## Execution context

Each handler receives a `TaskContextInterface`:

```typescript
interface TaskContextInterface<T = any> {
  id: string
  name: string
  queue?: string
  payload?: T
  data?: any
  trigger: "cron" | "interval" | "timeout" | "task"
  attempt: number
  scheduledAt: Date
  startedAt: Date
  scheduler: SchedulerControlInterface
}
```

## Cron expressions

The parser supports the **5-field** format (`minute hour day month day-of-week`) and the **6-field** format (`second minute hour day month day-of-week`):

- `*` (any), `?` (any, for day/`dow`)
- lists `1,15,45`, ranges `1-5`, steps `*/5` or `1-5/2`
- month names `JAN`–`DEC` and day names `SUN`–`SAT`
- macros `@yearly`, `@monthly`, `@weekly`, `@daily`, `@hourly`, `@minutely`, `@secondly`

Examples:

- `"0 3 * * *"` — every day at 03:00
- `"*/5 * * * * *"` — every 5 seconds
- `"30 9 * * 1-5"` — Monday to Friday at 09:30

## Queues and backends

The default backend is an **in-memory queue**. To use an external broker, register a backend:

```typescript
import { SchedulerManager, RedisQueueBackend, RabbitMqQueueBackend } from "raiton/core"

// Redis (nécessite `bun add redis`)
SchedulerManager.current.registerBackend("redis", new RedisQueueBackend({ url: "redis://localhost:6379" }))
// RabbitMQ (nécessite `bun add amqplib`)
SchedulerManager.current.registerBackend("rabbitmq", new RabbitMqQueueBackend({ url: "amqp://localhost" }))

// Route une file vers un backend précis
SchedulerManager.current.mapQueue("emails", "redis")
```

The `redis` and `amqplib` packages are loaded only on the first connection: the framework remains usable without them.

### Custom backend

Implement the `QueueBackendInterface` interface and register your backend:

```typescript
import { SchedulerManager } from "raiton/core"
import type { QueueBackendInterface } from "raiton/types"

class MyBackend implements QueueBackendInterface {
  readonly name = "my-broker"
  async connect() { /* ... */ }
  async disconnect() { /* ... */ }
  async enqueue(queue, message) { /* ... */ return message.id }
  async dequeue(queue, options) { /* ... */ return [] }
  async acknowledge(queue, receipt) { /* ... */ }
  async reject(queue, receipt, requeue) { /* ... */ }
  async length(queue) { /* ... */ return 0 }
  async purge(queue) { /* ... */ }
}

SchedulerManager.current.mapQueue("jobs", "my-broker")
SchedulerManager.current.registerBackend("my-broker", new MyBackend())
```

## Scheduler control

```typescript
import { SchedulerManager } from "raiton/core"

const mgr = SchedulerManager.current

mgr.pause("daily-cleanup")     // suspend un job
mgr.resume("daily-cleanup")    // le reprend
mgr.cancel("daily-cleanup")    // le supprime

const jobs = mgr.getJobs()     // état détaillé de tous les jobs
const info = mgr.getJob("daily-cleanup") // { nextRun, lastRun, runCount, failCount, running, ... }
```

## Global configuration

```typescript
SchedulerManager.current.configure({
  enabled: true,
  timezone: "UTC",
  defaultQueue: "default",
  maxConcurrentJobs: 100,
  backend: new RedisQueueBackend({ url: "redis://localhost:6379" }),
})
```

## HMR

`*.scheduler.ts` artifacts (and variants) support **hot reload**: a change reloads the jobs without restarting the process.

## Advantages

- declarative, typed API with no external dependency by default
- interchangeable backends (memory, Redis, RabbitMQ, custom)
- reuses the framework's dependency injection and lifecycle
- HMR and artifact discovery consistent with the rest of Raiton

## Drawbacks

- the in-memory queue is local to the process (no persistence)
- Redis/RabbitMQ support requires installing the corresponding package
- no dedicated dead-letter queue: a permanent failure is simply dropped

---

[← mcp](mcp.md) | [types →](types.md)
