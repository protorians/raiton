# `@Controllable()`

> **Navigation:** [← README](README.md) | [routes →](routes.md)

`@Controllable()` turns a class into a Raiton controller and associates a route prefix with it.

## Why use it

- group routes by resource
- give a clear base to the controller paths
- register the class in the container via `Injectable`

## How to use it

- place the decorator on a controller class
- pass a prefix, for example `"/users"`
- optionally pass a version as second argument, for example `@Controllable("/users", "v1")`
- combine it with `@Get()`, `@Post()` and the parameter decorators

## Example

```typescript
import { Controllable, Get } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
```

## Versioned controller

```typescript
@Controllable("/users", "v1")
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
// GET /v1/users and GET /users (neutral)
```

The options form is also supported:
`@Controllable({ prefix: "/users", version: ["v1", "v2"] })`.
The neutral path is kept by default; set `neutral: false` to expose only the
versioned paths, and see [versioning.md](versioning.md) for redirects.

## Advantages

- explicit controllers
- compatible with injection and routes
- reduces manual wiring

## Drawbacks

- imposes a class-based structure
- relies on TypeScript metadata

---

[← README](README.md) | [routes →](routes.md)
