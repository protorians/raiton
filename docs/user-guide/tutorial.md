# Full tutorial

> **Navigation:** [← responses](responses.md) | [plugins →](plugins.md)

This tutorial assembles the guide's building blocks into a concrete flow:
- project configuration
- server bootstrap
- controller
- service
- middleware
- structured response

## 1. Project configuration

Create a `raiton.config.ts` file at the root:

```typescript
export default {
  rootDir: "./source",
  version: "0.10.0",
  port: 5711,
  pathname: "/"
}
```

## 2. Entry point

In `source/main.ts`:

```typescript
import "reflect-metadata"
import { ThreadInterface } from "raiton/types"
import { Application } from "raiton/core"
import { RuntimeType } from "raiton/framework"
import { UsersController } from "./controllers/users.controller"

export default async (thread: ThreadInterface) => {
  const app = new Application({
    port: 5711,
    prefix: "/api"
  })

  app.get("/users", () => ({
    statusCode: 200,
    error: false,
    message: "Users retrieved",
    data: []
  }))

  return await thread.setup({
    application: app,
    runtime: RuntimeType.Bun
  }).run()
}
```

## 3. Business service

In `source/services/users.service.ts`:

```typescript
import { Injectable } from "raiton/framework"

@Injectable()
export class UsersService {
  private readonly users = [
    { id: "1", name: "John Doe" },
    { id: "2", name: "Jane Doe" }
  ]

  findAll() {
    return this.users
  }

  findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null
  }
}
```

## 4. Middleware

In `source/middleware/auth.middleware.ts`:

```typescript
export async function authMiddleware({ context, next }) {
  const token = context.req.headers.get("authorization")

  if (!token) {
    context.reply.status(401)
    return context.reply.send({
      statusCode: 401,
      error: true,
      message: "Unauthorized",
      data: null
    })
  }

  context.state.user = { id: "1", role: "admin" }
  await next()
}
```

## 5. Controller

In `source/controllers/users.controller.ts`:

```typescript
import { Controllable, Get, Inject, Param, Middleware } from "raiton/framework"
import { UsersService } from "../services/users.service"
import { authMiddleware } from "../middleware/auth.middleware"

@Controllable("/users")
@Middleware(authMiddleware)
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly usersService: UsersService
  ) {}

  @Get("/")
  list() {
    return {
      statusCode: 200,
      error: false,
      message: "Users retrieved",
      data: this.usersService.findAll()
    }
  }

  @Get("/:id")
  getOne(@Param("id") id: string) {
    const user = this.usersService.findById(id)

    if (!user) {
      return {
        statusCode: 404,
        error: true,
        message: "Utilisateur introuvable",
        data: null
      }
    }

    return {
      statusCode: 200,
      error: false,
      message: "User retrieved",
      data: user
    }
  }
}
```

## 6. Start the project

```bash
bun raiton dev
```

## 7. Expected result

- `GET /api/users` returns the list of users
- `GET /api/users/:id` returns a user or a 404 error
- the controller's routes are protected by an authentication middleware

## What this flow shows

- `source/main.ts` initializes the server
- `UsersService` contains the business logic
- `UsersController` exposes the API
- `authMiddleware` applies a cross-cutting rule
- responses stay standardized

---

[← responses](responses.md) | [plugins →](plugins.md)
