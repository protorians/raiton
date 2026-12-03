# `@Cache()`

> **Navigation:** [← middleware](middleware.md) | [health-check →](health-check.md)

`@Cache()` caches a route response for a time to live (`ttl`).
As long as an entry is fresh, the handler **is not re-executed**: the response
is served from the cache.

## Why use it

- lighten expensive endpoints (DB reads, computations, external calls)
- reduce perceived latency on low-volatility data
- save server resources during read peaks

## How to use it

- place `@Cache(options)` on a controller method, after the route decorator
- define a `ttl` suited to the volatility of your data
- optionally segment the cache with `vary`

## Example

```typescript
import { Controllable, Get, Cache } from "raiton/framework"

@Controllable("/products")
export class ProductController {
  @Get("/featured")
  @Cache({ ttl: 60_000 })
  featured() {
    // coûteux : n'est exécuté qu'une fois par minute
    return this.catalogue.featured()
  }
}
```

## Options

| Option | Type | default | Description |
|--------|------|--------|-------------|
| `ttl` | `number` | `60000` | validity duration (ms) |
| `enabled` | `boolean` | `true` | disable caching for the route |
| `key` | `(context, route?) => string` | auto | custom key |
| `vary` | `string[]` | `[]` | headers that are part of the key |
| `methods` | `string[]` | `['GET', 'HEAD']` | cached methods |

### Example with `vary`

```typescript
@Get("/")
@Cache({ ttl: 30_000, vary: ["accept-language"] })
list() { /* ... */ }
```

## Global configuration

Use `CacheManager` for default settings or an alternative store.

```typescript
import { CacheManager } from "raiton/framework"

CacheManager.configure({ ttl: 30_000, maxEntries: 5000 })
```

## Advantages

- simple: one decorator, no cache code to write
- customizable (TTL, key, vary, store)
- combines with ETags for validation

## Drawbacks

- a too long `ttl` can serve stale data
- the cache is in memory by default (not shared between processes)
- only use it on data that tolerates a slight delay

---

[← middleware](middleware.md) | [health-check →](health-check.md)
