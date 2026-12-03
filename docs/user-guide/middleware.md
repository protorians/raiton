# Middleware

> **Navigation:** [← injection](injection.md) | [responses →](responses.md)

Middleware lets you run logic before or after a route.
It is mainly used for cross-cutting tasks:
- authentication
- logging
- context enrichment
- access control

## How it works

A middleware receives:
- `context`, the request context
- `next()`, the function that moves on to the next middleware

```typescript
app.use(async ({ context, next }) => {
  console.log(`${context.req.method} ${context.req.url}`)
  await next()
})
```

## Global middleware

A global middleware applies to all routes.

```typescript
app.use(async ({ context, next }) => {
  context.state.startedAt = Date.now()
  await next()
  const duration = Date.now() - context.state.startedAt
  console.log(`Request handled in ${duration}ms`)
})
```

Why use it
- centralize a common rule
- avoid repeating the same code across several controllers

Advantages
- easy to attach
- reusable across the whole application

Drawbacks
- can hide logic if too many middlewares are stacked

## Middleware on a controller

```typescript
import { Controllable, Get, Middleware } from "raiton/framework"

const auth = async ({ context, next }) => {
  const token = context.req.headers.get("authorization")
  if (!token) {
    context.reply.status(401)
    return context.reply.send({ error: true, message: "Unauthorized" })
  }

  context.state.user = { id: "1", role: "admin" }
  await next()
}

@Controllable("/users")
@Middleware(auth)
export class UsersController {
  @Get("/")
  list() {
    return { ok: true }
  }
}
```

## Middleware on a route

```typescript
const logger = async ({ context, next }) => {
  console.log(`Route: ${context.req.url}`)
  await next()
}

@Get("/:id")
@Middleware(logger)
getOne(@Param("id") id: string) {
  return { id }
}
```

## Good practice

- keep middlewares short
- reserve business logic for services
- use `context.state` to share data along the request

---

[← injection](injection.md) | [responses →](responses.md)
