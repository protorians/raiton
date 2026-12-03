# API routes

> **Navigation:** [← README](README.md) | [responses →](responses.md)

Raiton describes routes in controller classes with `@Controllable()` and the HTTP decorators.

## Why use it

- group routes by business domain
- keep the code close to the HTTP intent
- simplify server wiring

## How to use it

- create a controller with `@Controllable("/users")`
- add `@Get()`, `@Post()`, `@Put()`, `@Patch()` or `@Delete()`
- use the parameter decorators to extract input data

## Example

```typescript
import { Controllable, Get, Post, Param, Body } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return []
  }

  @Get("/:id")
  getOne(@Param("id") id: string) {
    return { id }
  }

  @Post("/")
  create(@Body() payload: { name: string }) {
    return payload
  }
}
```

## Advantages

- readable
- aligned with HTTP vocabulary
- easy to evolve

## Drawbacks

- requires a structural convention
- can become bulky if a controller handles too many actions

---

[← README](README.md) | [responses →](responses.md)
