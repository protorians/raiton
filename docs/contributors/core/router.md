# Routing System

**Files:** `source/core/router/`
**Import:** `import { Router, Route, RouteMatcher, createHandler } from "raiton/core"`

> **Navigation:** [← application.md](application.md) | [↑ core/](README.md) | [middleware.md →](middleware.md)

## `Router`

Registers and looks up routes. Used internally by `PluginScope`.

```typescript
const router = new Router()

// Ajouter une route
const route = router.add("GET", "/users/:id", handler, "v1")

// Rechercher une route
const match = router.match("GET", "/users/42")
// → { route, parameters: { id: "42" } } ou null
```

### Methods

| Method | Description |
|---------|-------------|
| `add(method, path, handler, version?)` | Adds and returns a `Route` |
| `match(method, path)` | Looks up a route, returns `{ route, parameters }` or `null` |
| `getRoutes()` | Returns all registered routes (used by OpenAPI) |

## `Route`

Represents an individual route.

```typescript
class Route {
  method: HttpMethod
  path: string
  handler: Function
  version?: string
}
```

## `RouteMatcher`

Matching engine with URL parameter support.

```typescript
const matcher = new RouteMatcher()

matcher.add(route1)
const result = matcher.lookup("GET", "/users/42")
// result === { route: Route, parameters: { "0": "42" } } | null
```

**Matching rules:**

- Static segments: `/users/list` → exact match
- Named parameters: `/users/:id` → captures `{ "0": "42" }`
- Static routes take priority, then routes with parameters
- Parameters are indexed by position (`"0"`, `"1"`, ...) and mapped to the handler via `handler.utils.ts`

## `createHandler`

Wrapper that prepares a controller handler for execution:

```typescript
const wrappedHandler = createHandler(instance, routeMeta, controllerMeta)
// Le handler résultant :
// 1. Collecte les arguments depuis le contexte (req, reply, params, body...)
// 2. Valide les DTO si présents
// 3. Appelle la méthode du contrôleur
// 4. Valide la réponse (ViewModel)
```

### Argument collection (`handler.utils.ts`)

The system reads `@Param`, `@Query`, `@Body`, etc. metadata to automatically inject the right arguments into the controller method.

```typescript
// Exemple de ce que createHandler produit en interne :
async function handler(context: any) {
  const args = collectArguments(routeMeta, context)
  // args = [42, "Jean"] si la méthode a @Param("id") et @Query("name")
  return await instance[routeMeta.propertyKey](...args)
}
```

#### Body DTOs

For a `@Body()` argument typed by a class, `collectRouteArguments` calls
`new metatype(ctx.req.body)`. The DTO must extend `DataTransferObject`, whose
constructor copies the body onto the instance and tolerates a missing body
(`{}` by default) — no need to write `constructor(data) { super(data ?? {}) }`.

`validateDtoArguments` then validates the arguments that are `instanceof
DataTransferObject` (via `validation(false)`). The other injected arguments
(`req`, `params`, `query`, headers…) are not validated.

## Manual routing example

```typescript
import { Application, Router, RouteMatcher } from "raiton/core"
import { HttpMethod } from "raiton/framework"

const app = new Application({ port: 3000 })

// Via l'application
app.route(HttpMethod.GET, "/items/:id", async (ctx) => {
  const id = ctx.params?.id || ctx.req.param("id")
  return { id, name: "Item " + id }
})

// Via le router directement (usage avancé)
const router = new Router()
const route = router.add("GET", "/custom", handler)
```

## Matching with prefix and pathname

`Application.handle()` applies these transformations before matching:

1. If `config.pathname` is set (e.g. `/app`), it is removed from the start of the path.
2. If `config.prefix` is set (e.g. `/api`), it is added automatically in `Application.route()`.

```typescript
new Application({ prefix: "/api", pathname: "/app" })
// GET /app/api/users/42 → pathname résolu: /users/42 → route /users/:id
```

---

[← application.md](application.md) | [↑ core/](README.md) | [middleware.md →](middleware.md)
