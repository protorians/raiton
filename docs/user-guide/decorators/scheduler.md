# `@Scheduler()` and task decorators

> **Navigation:** [← mcp](mcp.md) | [README →](README.md)

The scheduler decorators are used to declare scheduled jobs and named tasks, executed by the `SchedulerManager`.

## Related decorators

- `@Scheduler()`
- `@Cron()`
- `@Every()` (alias `@Interval()`)
- `@Timeout()`
- `@Task()`

## Why use it

- schedule recurring or deferred work declaratively
- declare tasks that can be run on demand or through a queue
- keep a structure close to controllers and reuse injection

## How to use it

- mark the class with `@Scheduler({ name, queue })`
- schedule a method with `@Cron("0 3 * * *")`, `@Every("5m")` or `@Timeout("30s")`
- declare a named task with `@Task("name", { consume: true })`
- the scheduler starts automatically when the application starts

## Example

```typescript
import { Scheduler, Cron, Every, Task } from "raiton/framework"
import type { TaskContextInterface } from "raiton/types"

@Scheduler({ name: "jobs", queue: "default" })
export class JobsScheduler {
  @Cron("*/10 * * * * *", { name: "poll" })
  async poll(ctx: TaskContextInterface) {
    // toutes les 10 secondes
  }

  @Every("1m", { name: "metrics" })
  async metrics() {
    // toutes les minutes
  }

  @Task("report:generate", { consume: true, retries: 3 })
  async generate(ctx: TaskContextInterface<{ id: string }>) {
    // tâche nommée, dispatchable et consommable
  }
}
```

## Options

All method decorators accept `name`, `queue`, `timezone`, `singleton`, `concurrency`, `retries`, `retryDelay`, `timeout`, `catchUp`, `enabled`, `consume`, `priority` and `data`.

- `@Cron(expression, options)` — `expression` is a 5- or 6-field cron expression (or a macro such as `@daily`, `@hourly`…)
- `@Every(interval, options)` — `interval` is a number (ms) or a duration `"5s"`, `"1m30s"`, `"2h"`
- `@Timeout(delay, options)` — `delay` is a number (ms) or a duration `"30s"`
- `@Task(name, options)` — `name` is the unique name of the task

## Advantages

- declarative, readable API
- rich options (retries, timeout, concurrency, singleton)
- consistent with controllers, sockets and MCP servers

## Drawbacks

- scheduled execution depends on the running process (no persistence without an external backend)
- retries and timeout apply per execution, not per queue

---

[← mcp](mcp.md) | [README →](README.md)
