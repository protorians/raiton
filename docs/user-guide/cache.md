# Cache & ETag

> **Navigation:** [← security](security.md) | [health-check →](health-check.md)

Raiton provides two complementary HTTP performance mechanisms:

- **ETag** (validation): the client validates its copy and receives `304 Not Modified`.
- **Route cache** (expiration): the handler is not re-executed as long as
  the response is fresh.

## ETag — validation with `etag()`

Attach the `etag()` middleware to your application. It computes an ETag for
each response, sets the `ETag` header and replies `304` if the client already has
it (`If-None-Match`).

```typescript
import { Application } from "raiton/core"
import { etag } from "raiton/framework"

const app = new Application({ port: 3000 })

app.use(etag({
  weak: false,
  cacheControl: { maxAge: 60, public: true },
}))
```

### Customizing

`etag()` accepts a hashing algorithm, the weak marker, the header name
and an exclusion predicate:

```typescript
app.use(etag({
  weak: true,
  algorithm: async (body) =>
    crypto.createHash("sha1").update(body).digest("hex"),
  skip: (ctx) => ctx.req.method !== "GET",
}))
```

## Route cache — `@Cache()`

Cache a route's response for a `ttl` without re-executing the
handler:

```typescript
import { Controllable, Get, Cache } from "raiton/framework"

@Controllable("/products")
export class ProductController {
  @Get("/featured")
  @Cache({ ttl: 60_000, vary: ["accept-language"] })
  featured() {
    return this.catalogue.featured()
  }
}
```

Configure defaults and the store globally:

```typescript
import { CacheManager } from "raiton/framework"

CacheManager.configure({ ttl: 30_000, maxEntries: 5000 })
```

## Both together

A global (or per-route) `@Cache()` reduces the handler's work, and an `etag()`
upstream lets the client validate its copy — including responses served
from the cache.

> For details on all options: see the [`@Cache` decorator](decorators/cache.md).

---

[← security](security.md) | [health-check →](health-check.md)
