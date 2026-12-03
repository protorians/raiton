# Complete API example

> **Navigation:** [← responses](responses.md) | [← README](README.md)

This file assembles the essential building blocks for creating a simple resource.

## Example

```typescript
import { Controllable, Get, Post, Body, Param } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return {
      items: [{ id: "1", name: "John Doe" }],
      total: 1
    }
  }

  @Get("/:id")
  getOne(@Param("id") id: string) {
    return { id, name: "John Doe" }
  }

  @Post("/")
  create(@Body() payload: { name: string }) {
    return {
      id: crypto.randomUUID(),
      name: payload.name
    }
  }
}
```

## What this example shows

- a `users` resource
- a read by identifier
- a simple creation with a JSON body

## Good habit

- keep business logic in a service
- let the controller expose only the API

---

[← responses](responses.md) | [← README](README.md)
