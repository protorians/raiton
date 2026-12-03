# `@Guard()`

> **Navigation:** [← route-interaction](route-interaction.md) | [README →](README.md)

`@Guard()` attaches an access guard to a route or a controller through the framework's internal middleware mechanism.

## Why use it

- protect a resource
- centralize an access check
- return a `403 Forbidden` when the condition fails

## How to use it

- define a named guard
- place the decorator on the relevant class or method
- let the guard decide whether the request can continue

## Example

```typescript
import { Controllable, Get, Guard } from "raiton/framework"

@Controllable("/admin")
export class AdminController {
  @Get("/")
  @Guard({
    name: "admin-only",
    handler: async ({ context, next }) => {
      const role = context.state.user?.role
      if (role === "admin") {
        await next()
        return true
      }
      return false
    }
  })
  dashboard() {
    return { ok: true }
  }
}
```

## Advantages

- readable protection
- reusable access logic
- integrates with the middleware flow

## Drawbacks

- adds one more abstraction around security
- depends on framework-internal conventions

---

[← route-interaction](route-interaction.md) | [README →](README.md)
