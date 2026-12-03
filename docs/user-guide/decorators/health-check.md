# `@HealthCheck()`

> **Navigation:** [← route-interaction](route-interaction.md) | [README →](README.md)

`@HealthCheck()` qualifies a controller endpoint as a **health-check**. It marks the method with metadata (`path`, `tags`, `summary`, …) and, combined with a route decorator (`@Get`, `@Post`, …), registers the custom endpoint.

If you define **no** health-check, Raiton provides a **default** one on `GET /health`.

## Why use it

- expose a control point for infrastructure probes (load balancer, orchestrator, "liveness" / "readiness")
- centralize dependency checks (database, cache, external services)
- clearly qualify a method as a health endpoint in the code

## How to use it

- place `@HealthCheck()` on a controller method
- combine it with a route decorator to define the actual path
- customize the global response with `HealthCheckManager.configure(...)`
- add custom checks with `checks`

## Example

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

## Default health-check

If no controller defines a health-check, Raiton automatically registers `GET /health` after scanning the controllers. It returns:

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

As soon as you define your own endpoint on the same path, the default one is replaced.

## `@HealthCheck()` options

| Option | Type | default | Description |
| ------ | ---- | ------ | ----------- |
| `path` | `string` | `/health` | endpoint path |
| `tags` | `string[]` | `['Health']` | tags for the documentation |
| `summary` | `string` | – | endpoint summary |
| `description` | `string` | – | detailed description |
| `excludeFromDocs` | `boolean` | `false` | exclude from the documentation |

## Global configuration

`HealthCheckManager` lets you configure the default behavior.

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

The check results are aggregated in `data.checks`. The global status is:
- `unhealthy` if at least one check fails (`503 Service Unavailable` code)
- `degraded` otherwise
- `healthy` by default (`200` code)

## Advantages

- no code to write to get a control point
- customizable per controller or globally
- combines naturally with existing routes

## Drawbacks

- the default health-check stays minimal (uptime/version) as long as you do not add `checks`
- the global status depends on the quality of your checks

---

[← route-interaction](route-interaction.md) | [README →](README.md)
