# Scheduler Decorators

**File:** `source/framework/decorators/scheduler.decorator.ts`
**Import:** `import { Scheduler, Cron, Every, Timeout, Task } from "raiton/framework"`

> **Navigation:** [← openapi.md](openapi.md) | [↑ decorators/](README.md)

The scheduler decorators declare scheduled jobs and named tasks, compiled by `compileScheduler` and then managed by the `SchedulerManager`.

## `@Scheduler(options?)`

Marks a class as a job container. Registers the class in the DI (`Injectable` transient) and in the scheduler registry.

```typescript
@Scheduler({ name: "maintenance", queue: "default", timezone: "UTC" })
export class MaintenanceScheduler { /* ... */ }
```

**Internal behavior:**
1. `Injectable(LifetimeEnum.TRANSIENT, name)` → registers in the DI
2. `getSchedulerMetadata(target.prototype)` → class metadata
3. `registerScheduler(target)` → scheduler registry

## `@Cron(expression, options?)`

Schedules a method according to a 5- or 6-field cron expression (or a macro).

```typescript
@Cron("0 3 * * *", { name: "daily-cleanup", timezone: "Europe/Paris" })
async cleanup(ctx: TaskContextInterface) { /* ... */ }
```

## `@Every(interval, options?)` (alias `@Interval`)

Schedules a method at a fixed interval. `interval` is a number of milliseconds or a duration `"5s"`, `"1m30s"`, `"2h"`. The `immediate` option runs it once at startup.

```typescript
@Every("5m", { name: "heartbeat", immediate: true })
async heartbeat() { /* ... */ }
```

## `@Timeout(delay, options?)`

Schedules a single execution after `delay`.

```typescript
@Timeout("30s", { name: "warmup" })
async warmup() { /* ... */ }
```

## `@Task(name, options?)`

Declares a named task: dispatchable in-process, enqueueable on a queue and, if `consume: true`, consumed as a worker.

```typescript
@Task("email:welcome", { queue: "emails", consume: true, retries: 3, concurrency: 5 })
async welcome(ctx: TaskContextInterface<{ to: string }>) { /* ... */ }
```

## Metadata

Metadata is stored on the prototype via `METADATA_KEYS.SCHEDULER` (Reflect symbol):

```typescript
interface SchedulerMetaInterface {
  name: string
  queue: string
  timezone?: string
  jobs: JobMetaInterface[]
}
```

Each job (`JobMetaInterface`) carries `propertyKey`, `name`, `type` (`cron` | `interval` | `timeout` | `task`), the scheduling field (`cron` | `interval` | `delay`), `queue` and `options`.

## Notes

- The `*.scheduler.ts` artifacts (as well as `*.task.ts`, `*.cron.ts`, `*.job.ts`) are scanned at boot and reloaded in HMR (`hmr:scheduler`).
- The handler receives a `TaskContextInterface` (`name`, `queue`, `payload`, `trigger`, `attempt`, `scheduler`…).
- The common options (`singleton`, `concurrency`, `retries`, `retryDelay`, `timeout`, `catchUp`, `enabled`, `consume`, `priority`, `data`) are resolved by `SchedulerManager.resolveOptions()`.

---

[← openapi.md](openapi.md) | [↑ decorators/](README.md)
