# Route cache — `@Cache()`, `CacheManager`

**Files:** `source/framework/cache/cache.ts`, `source/framework/cache/cache.decorator.ts`
**Import:** `import { Cache, CacheManager, MemoryCacheStore } from "raiton/framework"`

> **Navigation:** [← etag.md](etag.md) | [↑ README](README.md) | [framework/](../README.md)

The route cache completely avoids running the handler as long as the response
is **fresh** (within the TTL window). It is an **expiration** strategy,
distinct from the **validation** provided by ETags.

## `@Cache(options)` — route decorator

```typescript
import { Controllable, Get, Cache } from "raiton/framework"

@Controllable("/products")
export class ProductController {
  @Get("/featured")
  @Cache({ ttl: 60_000 })
  featured() {
    return this.products.findFeatured()
  }
}
```

The decorator registers a middleware on the route. As long as the entry is
fresh, the response is served from the store **without** calling the handler.
On expiration, the handler runs again and the response is stored.

## `CacheOptions`

| Option | Type | Default | Description |
|--------|------|--------|-------------|
| `ttl` | `number` | `60_000` | validity duration (ms) |
| `enabled` | `boolean` | `true` | enables caching for the route |
| `maxEntries` | `number` | `1000` | maximum size of the in-memory store |
| `key` | `(context, route?) => string` | method + pathname + params | custom key |
| `vary` | `string[]` | `[]` | headers participating in the key (segmentation) |
| `methods` | `string[]` | `['GET', 'HEAD']` | HTTP methods cached |

### Segment by header

```typescript
@Cache({ ttl: 30_000, vary: ["accept-language"] })
list() { /* ... */ }
```

Two different languages will produce two distinct cache entries.

## `CacheManager` — global configuration

Like the framework's other managers, `CacheManager` configures the default
behavior and the shared store.

```typescript
CacheManager.configure({ ttl: 30_000, maxEntries: 5000 })
CacheManager.setStore(redisStore)   // store alternatif, p.ex. Redis
CacheManager.clear()                // vide le cache
```

## `MemoryCacheStore` & `CacheStore`

The default store is a bounded `MemoryCacheStore` (TTL + maximum size). An
alternative store must implement the `CacheStore` interface:

```typescript
interface CacheStore {
  get<T>(key: string): CacheEntry<T> | undefined
  set<T>(key: string, entry: CacheEntry<T>, ttl?: number): void
  has(key: string): boolean
  delete(key: string): boolean
  clear(): void
  size(): number
}
```

## Combination with ETags

The `etag()` middleware (global) runs before the `@Cache()` middleware (route).
On a response served from the cache, the ETag is computed on the cached body:
the client can therefore **validate** an already **fresh** response.

---

[← etag.md](etag.md) | [↑ README](README.md) | [framework/](../README.md)
