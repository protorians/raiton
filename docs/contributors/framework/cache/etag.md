# ETag — `Etagger`, `etag()`

**Files:** `source/framework/cache/etag.ts`
**Import:** `import { Etagger, etag, defaultEtagger } from "raiton/framework"`

> **Navigation:** [← README](README.md) | [↑ README](README.md) | [cache.md →](cache.md)

**Complete and customizable** ETag management system. It lets you:

- compute a stable ETag from the serialized response body (FNV-1a hashing by default);
- respond `304 Not Modified` when the client declares it holds the representation (`If-None-Match`);
- choose a **strong** or **weak** ETag (`W/"..."`);
- replace the hashing algorithm with a **custom** algorithm;
- drive the `Cache-Control` header automatically;
- exclude certain requests/responses from the computation.

## `etag(options?)` — ready-to-use middleware

```typescript
app.use(etag({
  weak: false,
  cacheControl: { maxAge: 60 },
}))
```

The middleware intercepts `context.reply.send`, computes the body's ETag,
sets the `ETag` header, applies `Cache-Control` and, if `If-None-Match` matches,
responds `304` with no body.

## `ETagOptions`

| Option | Type | Default | Description |
|--------|------|--------|-------------|
| `enabled` | `boolean` | `true` | enables generation |
| `weak` | `boolean` | `false` | weak ETag (`W/"..."`) |
| `algorithm` | `(body: string) => string \| Promise<string>` | FNV-1a | custom hasher |
| `cacheControl` | `boolean \| { ... }` | `false` | automatic `Cache-Control` headers |
| `headerName` | `string` | `'ETag'` | name of the response header |
| `skip` | `(context, body) => boolean` | – | exclude a request/response |

### `cacheControl`

- `true` → `no-cache`
- `{ public: true, maxAge: 60 }` → `public, max-age=60`
- `{ noStore: true }` → `private, no-store`

## `Etagger` — programmatic usage

```typescript
const etagger = new Etagger({ weak: true, cacheControl: { maxAge: 300 } })

const { tag, body, notModified } = await etagger.evaluate(context, payload)
if (notModified) {
  context.reply.status(304)
  context.reply.send(null)
} else {
  context.reply.send(body)
}
```

### `Etagger` API

| Method | Description |
|---------|-------------|
| `generate(body)` | computes the ETag value (`"..."` or `W/"..."`) |
| `matches(clientTags, tag)` | tests `If-None-Match` (`*` accepted) |
| `evaluate(context, body)` | applies headers + 304 decision, returns `{ tag, body, notModified }` |
| `static apply(context, body, options?)` | single-call shortcut |

## Example — custom hashing

```typescript
app.use(etag({ algorithm: async (body) => {
  const bytes = new TextEncoder().encode(body)
  const digest = await crypto.subtle.digest("SHA-1", bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("")
}}))
```

---

[← README](README.md) | [↑ README](README.md) | [cache.md →](cache.md)
