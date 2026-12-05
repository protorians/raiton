# Route decorators

> **Navigation:** [← controllable](controllable.md) | [parameters →](parameters.md)

Route decorators define the HTTP verbs and the path associated with a method.

## Related decorators

- `@Get()`
- `@Post()`
- `@Put()`
- `@Patch()`
- `@Delete()`
- `@Options()`
- `@Head()`
- `@Trace()`
- `@Version()` — see [versioning.md](versioning.md)

## Why use it

- keep the code close to the HTTP behavior
- make the supported verbs explicit
- avoid configuring routes by hand

## How to use it

- place the decorator on a public method
- give a relative path, for example `"/:id"`
- combine it with `@Controllable("/users")`

## Example

```typescript
import { Controllable, Get, Post } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return []
  }

  @Post("/")
  create() {
    return { ok: true }
  }
}
```

## Versioned route

A route decorator accepts an optional version as its second argument. The
version is prepended to the path, while the neutral (unversioned) path is kept
by default:

```typescript
@Controllable("/users")
export class UsersController {
  @Get("/", "v1")
  list() {
    return []
  }

  @Get("/", { version: "v2" })
  listV2() {
    return []
  }
}
// GET /v1/users, GET /v2/users and GET /users
```

See [versioning.md](versioning.md) for controller-level versions, neutral
paths, automatic `v1` redirects and custom redirects.

## Advantages

- readable
- very close to HTTP
- simple to maintain

## Drawbacks

- multiplies methods on a single controller
- depends on a good naming convention

---

[← controllable](controllable.md) | [parameters →](parameters.md)
