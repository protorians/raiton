# Middleware

**Files:** `source/core/middleware/`
**Import:** `import { middlewareCompose, MiddlewarePipeline } from "raiton/core"`

> **Navigation:** [← router.md](router.md) | [↑ core/](README.md) | [controller.md →](controller.md)

## `MiddlewarePipeline`

Stack of middlewares executed sequentially in registration order (Koa-style).

```typescript
const pipeline = new MiddlewarePipeline()

// Ajouter un middleware
pipeline.use(async ({ context, next }) => {
  console.log("Avant")
  await next()
  console.log("Après")
})

// Exécuter avec un gestionnaire final
await pipeline.run(ctx, finalHandler)
```

### Middleware signature

```typescript
type MiddlewareType = (params: MiddlewareParametersInterface) => any

interface MiddlewareParametersInterface {
  context: RequestContext   // Contexte de la requête en cours
  next: () => Promise<any> // Fonction pour passer au suivant
}
```

**Imperative rule:** a middleware **must** call `await next()` to hand control to the next middleware. Without it, the chain is interrupted.

## `middlewareCompose`

Koa-style composition function. Used internally by `MiddlewarePipeline`.

```typescript
const composed = middlewareCompose([mw1, mw2, mw3])
// Retourne une fonction (ctx) => Promise<any>
await composed(ctx)
```

## Examples

### Execution time logger

```typescript
app.use(async ({ context, next }) => {
  const start = performance.now()
  await next()
  const duration = performance.now() - start
  console.log(`${context.req.method} ${context.req.url} → ${duration.toFixed(2)}ms`)
})
```

### Basic authentication

```typescript
app.use(async ({ context, next }) => {
  const token = context.req.headers.get("authorization")
  if (!token) {
    context.reply.status(401)
    return context.reply.send({ error: "Unauthorized" })
  }
  context.state.user = await verifyToken(token)
  await next()
})
```

### IP blocking

```typescript
app.use(async ({ context, next }) => {
  const ip = getRealIp(context.req)
  if (blockedIps.includes(ip)) {
    context.reply.status(403)
    return context.reply.send({ error: "Forbidden" })
  }
  await next()
})
```

### Middleware on a specific route (via decorator)

```typescript
import { Controllable, Get, Middleware } from "raiton/framework"

const logger = async ({ context, next }) => {
  console.log(`Route spécifique: ${context.req.url}`)
  await next()
}

@Controllable("/users")
export class UserController {
  @Get("/:id")
  @Middleware(logger) // ← middleware uniquement sur cette route
  getById(@Param("id") id: string) {
    return { id }
  }
}
```

### Middleware on an entire controller

```typescript
import { Controllable, Get, Middleware } from "raiton/framework"

const auth = async ({ context, next }) => {
  if (!context.req.headers.get("authorization")) {
    context.reply.status(401)
    return
  }
  await next()
}

@Controllable("/admin")
@Middleware(auth) // ← middleware sur toutes les routes du contrôleur
export class AdminController {
  @Get("/dashboard")
  dashboard() {
    return { sensitive: "data" }
  }
}
```

## Execution order

Middlewares are executed in this order:

1. **bodyParserPlugin** (registered automatically by `Application.initialize()`) → parses the body
2. **Security.headers** (registered automatically) → security headers
3. **Plugin middlewares** (registration order)
4. **Global middlewares** (`app.use()`)
5. **Controller middleware** (`@Middleware` on the class)
6. **Route middleware** (`@Middleware` on the method)
7. **Route handler**

## Pipeline and `RequestContext`

The `RequestContext` travels through the entire chain and can be enriched via `context.state`:

```typescript
// Middleware 1 : authentification
app.use(async ({ context, next }) => {
  context.state.user = { id: 1, role: "admin" }
  await next()
})

// Middleware 2 : vérification de rôle
app.use(async ({ context, next }) => {
  if (context.state.user.role !== "admin") {
    context.reply.status(403)
    return
  }
  await next()
})

// Handler
app.get("/admin/data", (ctx) => {
  return { user: ctx.state.user, data: "secret" }
})
```

---

[← router.md](router.md) | [↑ core/](README.md) | [controller.md →](controller.md)
