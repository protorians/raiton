# Controller and Route Decorators

**File:** `source/framework/decorators/controllable.decorator.ts`, `routable.decorator.ts`
**Import:** `import { Controllable, Get, Post, Put, Patch, Delete, Options, Head, Trace, Version, VersionRedirect } from "raiton/framework"`

> **Navigation:** [← decorators/](README.md) | [↑ decorators/](README.md) | [parametrable.md →](parametrable.md)

## `@Controllable(prefix?)`

Marks a class as a REST controller. The prefix is optional.

```typescript
@Controllable("/users")
export class UserController {
  // ...
}
```

**How it works internally:**
1. Calls `@Injectable(LifetimeEnum.TRANSIENT, className)` → registers the controller in the DI
2. Creates the metadata via `getControllerMetadata(target.prototype)` and sets the prefix

**Without a prefix:**

```typescript
@Controllable()
export class HealthController {
  @Get("/health")  // Route : /health
  check() { return "ok" }
}
```

## `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Options`, `@Head`, `@Trace`

Declare an HTTP route on a controller method.

```typescript
@Controllable("/users")
export class UserController {
  @Get("/")                       // GET /users
  list() { return [] }

  @Get("/:id")                    // GET /users/:id
  get(@Param("id") id: string) { return { id } }

  @Post("/")                      // POST /users
  create(@Body() data: any) { return data }

  @Put("/:id")                    // PUT /users/:id
  update(@Param("id") id: string, @Body() data: any) { return { id, ...data } }

  @Patch("/:id")                  // PATCH /users/:id
  patch(@Param("id") id: string, @Body() data: any) { return { id, ...data } }

  @Delete("/:id")                 // DELETE /users/:id
  remove(@Param("id") id: string) { return { deleted: true } }

  @Options("/")                   // OPTIONS /users
  options() { return { methods: ["GET", "POST"] } }

  @Head("/:id")                   // HEAD /users/:id
  head(@Param("id") id: string) { return }

  @Trace("/")                     // TRACE /users
  trace() { return { message: "trace" } }
}
```

## Paths and URL parameters

The `:param` segments in the path automatically extract the value from the URL:

```typescript
@Controllable("/api")
export class ApiController {
  @Get("/users/:userId/posts/:postId")
  getPost(
    @Param("userId") userId: string,
    @Param("postId") postId: string,
  ) {
    return { userId, postId }
  }
}
```

## Versioned routes

The `version` can be declared directly with decorators. The version becomes the
first URL segment (`/v1/users`) and the neutral (unversioned) path is kept by
default:

```typescript
import { Controllable, Get, Version } from "raiton/framework"

@Controllable("/users", "v1")
export class UserController {
  @Get("/")
  list() { return [] }

  @Version("v2")
  @Get("/legacy")
  legacy() { return [] }
}
```

Several forms are supported:

- `@Controllable(prefix, version)` / `@Controllable({ prefix, version })`
- `@Version(version)` on the class or on a method
- `@Get(path, version)` / `@Get(path, { version })`
- `@VersionRedirect(from, to)` for explicit redirects

Precedence: method `@Version` > route decorator option > controller version.
Passing an array exposes the route under each version. The neutral version
(`VERSION_NEUTRAL`, `"neutral"`) is added automatically unless `neutral: false`
is passed. When `v1` is not explicitly declared, it redirects to the neutral
path unless `legacyRedirect: false` is passed. `compileController` registers one
`Route` per effective version plus the redirect routes, and the HMR tracker
removes them all on recompilation.

## Complete example

```typescript
import { Controllable, Get, Post, Put, Delete, Param, Body } from "raiton/framework"

interface User {
  id: number
  name: string
  email: string
}

let users: User[] = [{ id: 1, name: "Alice", email: "alice@example.com" }]
let nextId = 2

@Controllable("/users")
export class UserController {
  @Get("/")
  list(): User[] {
    return users
  }

  @Get("/:id")
  get(@Param("id") id: string): User | undefined {
    return users.find(u => u.id === Number(id))
  }

  @Post("/")
  create(@Body() data: Omit<User, "id">): User {
    const user = { id: nextId++, ...data }
    users.push(user)
    return user
  }

  @Put("/:id")
  update(@Param("id") id: string, @Body() data: Partial<User>): User | undefined {
    const index = users.findIndex(u => u.id === Number(id))
    if (index === -1) return undefined
    users[index] = { ...users[index], ...data }
    return users[index]
  }

  @Delete("/:id")
  remove(@Param("id") id: string): { deleted: boolean } {
    const index = users.findIndex(u => u.id === Number(id))
    if (index !== -1) users.splice(index, 1)
    return { deleted: index !== -1 }
  }
}
```

---

[← decorators/](README.md) | [↑ decorators/](README.md) | [parametrable.md →](parametrable.md)
```
