# Types

> **Navigation:** [← sockets](sockets.md) | [tutorial →](tutorial.md)

The `raiton/types` package groups the interfaces used to type the bootstrap, controllers, request context, middlewares and plugins.

This page does not list all the framework's internal types. It highlights the ones you will most often use to build a typed API server.

## Why use them

- avoid `any` objects in the entry point and business layers
- make signatures explicit
- improve autocompletion in the editor
- secure the contracts between `source/main.ts`, middlewares and plugins

## Main types

- `ThreadInterface`: server orchestration and application startup
- `ApplicationInterface`: application instance configured with `port`, `prefix` and routes
- `ContextInterface`: request context available in handlers and some middlewares
- `MiddlewareParametersInterface`: input contract of a functional middleware
- `PluginInterface`: minimal shape of a Raiton plugin
- `RouteHandlerCallable`: signature of a route handler

## Usage example

```typescript
import { Application } from "raiton/core"
import { RuntimeType } from "raiton/framework"
import type {
  ThreadInterface,
  ContextInterface,
  MiddlewareParametersInterface,
  PluginInterface
} from "raiton/types"

const loggerPlugin: PluginInterface = {
  name: "logger",
  setup(scope) {
    scope.app.use(async ({ context, next }) => {
      console.log(`${context.req.method} ${context.req.url}`)
      await next()
    })
  }
}

export default async (thread: ThreadInterface) => {
  const app = new Application({
    port: 5711,
    prefix: "/api"
  })

  app.register(loggerPlugin)

  app.get("/health", (ctx: ContextInterface) => {
    ctx.reply.status(200)
    return {
      statusCode: 200,
      error: false,
      message: "OK",
      data: null
    }
  })

  const authMiddleware = async ({ context, next }: MiddlewareParametersInterface) => {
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

    await next()
  }

  app.use(authMiddleware)

  return await thread.setup({
    application: app,
    runtime: RuntimeType.Bun
  }).run()
}
```

## How to use them

- import types with `import type` when they are only needed for compilation
- use `ThreadInterface` in `source/main.ts` to type the bootstrap
- use `ContextInterface` in handlers if you want to explicitly type the context
- use `MiddlewareParametersInterface` to write functional middlewares
- use `PluginInterface` to describe a reusable plugin

## Advantages

- more readable code
- less ambiguity about the objects being handled
- better error detection during development
- natural integration with TypeScript

## Drawbacks

- exposing several interfaces can seem more verbose at first
- some types are internal and only useful for advanced cases
- explicit typing requires a bit more discipline in signatures

## Key takeaways

If you only remember a few types, start with `ThreadInterface`, `ApplicationInterface`, `ContextInterface`, `MiddlewareParametersInterface` and `PluginInterface`.
They cover most of a Raiton application's entry points.

---

[← sockets](sockets.md) | [tutorial →](tutorial.md)
