# Versioning decorators

> **Navigation:** [← routes](routes.md) | [parameters →](parameters.md)

Raiton can expose the same controller or a single route through one or several
API versions without duplicating classes. The version becomes the first segment
of the URL, right after the application prefix.

Versioned routes also keep the **neutral** (unversioned) path by default, so
existing clients continue to work. When `v1` is not explicitly declared, it is
registered as a redirect to the neutral path.

## Related decorators and constants

- `@Version()` on a controller class, or on a route method
- `@VersionRedirect()` for custom version redirects
- `@Controllable(prefix, version)` / `@Controllable({ prefix, version })`
- `@Get(path, version)` / `@Get(path, { version })` for any HTTP method
  decorator
- `VERSION_NEUTRAL` (`"neutral"`) to target the unversioned path

## Why use it

- keep a `v1` endpoint while introducing a `v2`
- expose a stable route under several versions during a migration
- keep controllers free of duplicated `"/v1"` / `"/v2"` prefixes
- feed the versioned path to OpenAPI and the manifest automatically

## Default behaviour

```typescript
import { Controllable, Get, Version } from "raiton/framework"

@Version("v2", "v3")
@Controllable("/users")
export class UsersController {
  @Get("/me")
  me() {
    return { ok: true }
  }
}
```

With `prefix: "/api"` on the application:

```text
GET /api/v2/users/me   → 200  (handler)
GET /api/v3/users/me   → 200  (handler)
GET /api/users/me      → 200  (handler, neutral path)
GET /api/v1/users/me   → 308  Location: /api/users/me
```

- the **neutral** path is included automatically;
- `v1` is **not** declared, so it becomes a redirect to the neutral path;
- the redirect uses `308` so non-`GET` methods keep their method and body;
- query parameters are preserved.

## Version the whole controller

```typescript
@Controllable("/users", "v1")
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
// GET /v1/users and GET /users
```

The options form is equivalent:

```typescript
@Controllable({ prefix: "/users", version: ["v2", "v3"] })
export class UsersController {}
```

## Use `@Version()` on the class

```typescript
@Version("v1")
@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
```

Decorator order does not matter between `@Version()` and `@Controllable()`.

## Override the version on one route

```typescript
@Controllable("/users", "v1")
export class UsersController {
  @Version("v2")
  @Get("/")
  listV2() {
    return []
  }

  @Get("/legacy")
  listV1() {
    return []
  }
}
// GET /v2/users and GET /users
// GET /v1/users/legacy and GET /users/legacy
```

The route decorator accepts the version directly too:

```typescript
@Get("/", "v2")
list() {}

@Get("/", { version: "v2" })
list() {}
```

## Expose several versions at once

Pass an array, or several arguments to `@Version()`:

```typescript
@Version("v1", "v2")
@Controllable("/users")
export class UsersController {
  @Get("/:id")
  show() {
    return { id: 1 }
  }
}
// GET /v1/users/:id
// GET /v2/users/:id
// GET /users/:id
```

## Disable the neutral path

Keep only the versioned paths:

```typescript
@Controllable({ prefix: "/users", version: "v2", neutral: false })
export class UsersController {}
// GET /v2/users only
```

This is useful when a separate legacy controller already owns the unversioned
path.

## Disable the automatic `v1` redirect

```typescript
@Version("v2", { legacyRedirect: false })
@Controllable("/users")
export class UsersController {}
// GET /v2/users and GET /users, but no /v1/users redirect
```

## Custom redirects

`@VersionRedirect(from, to)` redirects one version of the route to another:

```typescript
@Version("v2")
@VersionRedirect("v1", "v2")
@Controllable("/users")
export class UsersController {
  @Get("/me")
  me() {}
}
// GET /v1/users/me → 308 /v2/users/me
```

An explicit redirect always wins over the automatic `v1` → neutral redirect.
Redirects can also be declared on a controller:

```typescript
@VersionRedirect("v1", VERSION_NEUTRAL)
@Controllable("/users")
export class UsersController {}
```

## Precedence

The effective version is resolved in this order:

1. `@Version()` on the method
2. the version passed to the route decorator (`@Get(path, version)`)
3. the controller version (`@Controllable` or `@Version()` on the class)

A route without any version keeps its original unversioned path.

Versions are normalized: leading/trailing slashes are removed, repeated slashes
are collapsed and duplicates are ignored. `"v1"`, `"/v1"` and `"/v1/"` all
produce the same `/v1/...` path.

## Migration recipes

### 1. Keep the legacy controller

If the legacy handler must keep its own behaviour, disable the neutral path on
the versioned controller and let the legacy controller own `/users`:

```typescript
@Controllable("/users")
export class UsersLegacyController {
  @Get("/me")
  me() { return this.legacyLogic() }
}

@Controllable({ prefix: "/users", version: "v2", neutral: false })
export class UsersV2Controller {
  @Get("/me")
  me() { return this.v2Logic() }
}
```

```text
GET /users/me     → legacy handler
GET /v2/users/me  → v2 handler
```

### 2. Redirect the old version

```typescript
@Version("v2")
@VersionRedirect("v1", "v2")
@Controllable("/users")
export class UsersController {}
```

```text
GET /v1/users/me → 308 /v2/users/me
```

### 3. Alias a version to the neutral path

With the default behaviour, versioned routes already alias the neutral path:

```typescript
@Version("v2", "v3")
@Controllable("/users")
export class UsersController {}
```

```text
GET /users/me     → handler (neutral alias)
GET /v2/users/me  → handler
GET /v3/users/me  → handler
GET /v1/users/me  → redirect to /users/me
```

## Advantages

- no duplicated controller classes per version
- existing unversioned clients keep working by default
- explicit or automatic redirects make migrations safe
- works with parameters, middleware, guards, contracts and OpenAPI
- multiple versions can coexist during a migration
- HMR recompilation removes and re-registers every declared version and
  redirect

## Drawbacks

- version changes are visible in the public URL
- every declared version runs the same handler unless you branch inside it
- automatic redirects must be disabled when another controller owns the same
  neutral path (`neutral: false`)

---

[← routes](routes.md) | [parameters →](parameters.md)
