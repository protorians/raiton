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

## Advantages

- explicit controllers
- compatible with injection and routes
- reduces manual wiring

## Drawbacks

- imposes a class-based structure
- relies on TypeScript metadata

---

[← README](README.md) | [routes →](routes.md)
