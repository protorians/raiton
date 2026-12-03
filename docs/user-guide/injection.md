# Dependency injection and services

> **Navigation:** [← api](api/README.md) | [plugins →](plugins.md)

The recommended pattern is to let the controller orchestrate the request, then delegate the business logic to the service.

This layer is often used to encapsulate calls to a database, an external API or a storage system.

```typescript
import { Injectable } from "raiton/framework"

@Injectable()
export class UserService {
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

  create(name: string) {
    const user = { id: crypto.randomUUID(), name }
    this.users.push(user)
    return user
  }
}
```

```typescript
import { Controllable, Get, Inject, Param } from "raiton/framework"
import { UserService } from "../services/user.service"

@Controllable("/users")
export class UserController {
  constructor(
    @Inject(UserService) private readonly userService: UserService
  ) {}

  @Get("/")
  list() {
    return this.userService.findAll()
  }

  @Get("/:id")
  getOne(@Param("id") id: string) {
    const user = this.userService.findById(id)
    return user ?? { error: true, statusCode: 404, message: "Utilisateur introuvable" }
  }
}
```

Use this approach to clearly separate:
- controllers
- business logic
- persistence

## Why it is useful

- tests target the service without starting the whole server
- controllers stay thin
- business rules become reusable

## Naming convention

A common convention is to name services by domain and by role:
- `UsersService`
- `UsersRepository`
- `UsersController`

This convention helps quickly identify the domain and the role of the service.

---

[← api](api/README.md) | [plugins →](plugins.md)
