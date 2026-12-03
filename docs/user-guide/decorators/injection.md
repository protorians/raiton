# `@Injectable()` and `@Inject()`

> **Navigation:** [← parameters](parameters.md) | [middleware →](middleware.md)

These two decorators handle dependency injection in Raiton.

## Why use it

- separate business logic from the HTTP transport
- reuse services across multiple controllers
- clearly declare what must be instantiated by the container

## How to use it

- mark a class with `@Injectable()`
- inject it into a constructor or a property with `@Inject()`
- prefer constructor injection for required dependencies

## Example

```typescript
import { Controllable, Get, Injectable, Inject } from "raiton/framework"

@Injectable()
class UsersService {
  findAll() {
    return []
  }
}

@Controllable("/users")
export class UsersController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get("/")
  list() {
    return this.usersService.findAll()
  }
}
```

## Advantages

- cleaner architecture
- improved testability
- decoupling between layers

## Drawbacks

- requires discipline around tokens and classes
- can become opaque if too many dependencies are injected

---

[← parameters](parameters.md) | [middleware →](middleware.md)
