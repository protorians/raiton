# `@Middleware()`

> **Navigation:** [← injection](injection.md) | [socket →](socket.md)

`@Middleware()` associates a middleware with a controller or a route.

## Why use it

- apply a cross-cutting rule to a set of routes
- protect a controller without repeating the same logic
- run processing before the main handler

## How to use it

- pass a middleware function to `@Middleware()`
- use it at class level to cover the entire controller
- use it at method level for a targeted case

## Example

```typescript
import { Controllable, Get, Middleware } from "raiton/framework"

async function auth({ context, next }) {
  const token = context.req.headers.get("authorization")
  if (!token) {
    context.reply.status(401)
    return context.reply.send({ statusCode: 401, error: true, message: "Unauthorized", data: null })
  }
  await next()
}

@Controllable("/users")
@Middleware(auth)
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
```

## Advantages

- reusable
- centralizes access or log rules
- keeps handlers focused on the business logic

## Drawbacks

- can hide the actual flow if too many layers are stacked
- requires a good understanding of the execution order

---

[← injection](injection.md) | [socket →](socket.md)
