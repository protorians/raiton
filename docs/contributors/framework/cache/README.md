# Cache & ETag Module

**Files:** `source/framework/cache/`
**Import:** `import { Cache, etag, Etagger, CacheManager } from "raiton/framework"`

> **Navigation:** [← framework/](../README.md) | [↑ framework/](../README.md) | [etag.md →](etag.md)

The `cache/` module groups two complementary HTTP performance mechanisms:
**ETags** (validation) and **route cache** (expiration).

## Table of contents

| File | Description |
|---------|-------------|
| [etag.md](etag.md) | Complete and customizable ETag management |
| [cache.md](cache.md) | Response caching on routes via decorator |

## Exports overview

```text
cache/
├── index.ts            → Réexporte le module
├── types.ts            → Options ETag & Cache
├── etag.ts             → Etagger (manager) + etag() (middleware)
├── cache.ts            → MemoryCacheStore + CacheManager + createCacheMiddleware
└── cache.decorator.ts  → @Cache (décorateur de route)
```

## The two strategies

| Mechanism | Goal | Trigger | Handler cost |
|-----------|----------|-------------|-----------------|
| `etag()` / `Etagger` | Validation (`304 Not Modified`) | `If-None-Match` header | Executed |
| `@Cache()` | Expiration ("fresh", no execution) | TTL | Skipped |

Both mechanisms stack: a `@Cache()` reduces the handler's work,
while an upstream (global) `etag()` lets the client validate its copy.

## Enabling

ETag and cache **are not enabled by default** — unlike security
headers — so as not to change the behavior of existing applications.
The developer wires them explicitly.

```typescript
import { etag } from "raiton/framework"

const app = new Application({ port: 3000 })

app.use(etag({ weak: false, cacheControl: { maxAge: 60 } }))
```

---

[← framework/](../README.md) | [↑ framework/](../README.md) | [etag.md →](etag.md)
