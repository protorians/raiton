# Health-check

> **Navigation:** [← security](security.md) | [https →](https.md)

Health-checks let you expose a control endpoint for infrastructure probes (load balancer, orchestrator, "liveness" / "readiness"). Raiton provides a **default** endpoint and lets you **customize** it through `@HealthCheck()` and `HealthCheckManager`.

## Default endpoint

With no configuration at all, Raiton automatically registers `GET /health` **after** scanning controllers.

```json
{
  "statusCode": 200,
  "message": "Service is healthy",
  "data": {
    "status": "healthy",
    "timestamp": "2026-09-03T12:00:00.000Z",
    "uptime": 42.1,
    "version": "0.0.0"
  }
}
```

As soon as you define your own health-check, the default one is replaced.

## Defining a custom health-check

Use `@HealthCheck()` on a method combined with a route decorator.

```typescript
import { Controllable, Get, HealthCheck, HttpStatus, RaitonResponses } from "raiton/framework"

@Controllable()
export class HealthController {
  @Get("/health")
  @HealthCheck({ summary: "État de l'application" })
  check() {
    return RaitonResponses(
      "Service is healthy",
      { status: "healthy" },
      HttpStatus.OK,
      { error: false }
    )
  }
}
```

You can return a `503 Service Unavailable` status code when the application is unhealthy.

## Configuring the default behavior

`HealthCheckManager.configure(...)` acts on the default health-check (and on the applicable middleware skips).

```typescript
import { HealthCheckManager, HttpStatus } from "raiton/framework"

HealthCheckManager.configure({
  path: "/health",
  response: {
    statusCode: HttpStatus.OK,
    message: "All systems operational"
  }
})
```

### Custom checks

Add dependency checks to enrich the response.

```typescript
HealthCheckManager.configure({
  checks: [
    {
      name: "database",
      check: async () => {
        // testez votre connexion
        return { status: "healthy" as const }
      }
    },
    {
      name: "cache",
      check: async () => ({ status: "degraded" as const, message: "cache partiellement disponible" })
    }
  ]
})
```

Results are aggregated in `data.checks`. The overall status is:
- `unhealthy` if at least one check fails (code `503`)
- `degraded` otherwise
- `healthy` by default (code `200`)

### Fully custom handler

`registerCustomHandler` completely replaces the response logic of the default health-check.

```typescript
HealthCheckManager.registerCustomHandler((ctx) => {
  return { ok: true, memory: process.memoryUsage() }
})
```

## Types and options

- `HealthCheckManager.configure(config)`: `path`, `response` (`statusCode`, `message`), `checks`.
- `@HealthCheck(options)`: `path`, `tags`, `summary`, `description`, `excludeFromDocs`.
- `HealthCheckCheck`: `{ name, check }` where `check` returns `{ status, message? }`.

## Good practice

- keep the health endpoint lightweight and free of heavy business logic
- use `checks` for critical dependencies (database, cache)
- return `503` when the application can no longer process requests

---

[← security](security.md) | [https →](https.md)
