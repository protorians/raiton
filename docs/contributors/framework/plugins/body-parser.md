# Body Parser Plugin

**File:** `source/framework/plugins/body-parser.plugin.ts`
**Import:** `import { bodyParserPlugin } from "raiton/framework"`

> **Navigation:** [← plugins/](README.md) | [↑ plugins/](README.md) | [openapi.md →](openapi.md)

Middleware for automatic parsing of HTTP request bodies. Automatically enabled by `Application.initialize()`.

```typescript
bodyParserPlugin(): PluginInterface
```

## Supported formats

| Content-Type | Result |
|-------------|----------|
| `application/json` | `req.body` → parsed JSON object |
| `multipart/form-data` | `req.body` → fields, `req.files` → all files, `req.file` → first file |
| `application/x-www-form-urlencoded` | `req.body` → `Record<string, string>` |
| `text/*` | `req.body` → raw string |
| `GET/HEAD` (no body) | `req.body` = `req.query` (parsed query string) |

## Resulting properties

```typescript
// Après le passage du bodyParserPlugin :
context.req.body    // Corps parsé (objet, Record, string, ou Uint8Array)
context.req.query   // Query string parsée en Record<string, string>
context.req.files   // Fichiers uploadés (multipart) : Record<string, FileInfo>
context.req.file    // Premier fichier uploadé (multipart)

// FileInfo structure :
interface FileInfo {
  name: string
  type: string
  size: number
  lastModified: number
  buffer: Buffer
}
```

## Examples

### JSON

```typescript
@Controllable("/users")
export class UserController {
  @Post("/")
  create(@Body() data: { name: string; email: string }) {
    // Content-Type: application/json
    // Body: {"name": "Alice", "email": "alice@example.com"}
    // → data = { name: "Alice", email: "alice@example.com" }
    return { success: true, data }
  }
}
```

### URL-encoded form

```typescript
@Controllaro("/form")
export class FormController {
  @Post("/submit")
  submit(@Body() data: Record<string, string>) {
    // Content-Type: application/x-www-form-urlencoded
    // Body: name=Alice&email=alice@example.com
    // → data = { name: "Alice", email: "alice@example.com" }
    return data
  }
}
```

### Multipart (file upload)

```typescript
@Controllable("/files")
export class FileController {
  @Post("/upload")
  upload(
    @Body() fields: Record<string, string>,
    @UploadedFile("avatar") file?: {
      name: string
      type: string
      size: number
      buffer: Buffer
    },
  ) {
    // Content-Type: multipart/form-data
    // Fields: { description: "Mon avatar" }
    // File: avatar (fichier image)
    return {
      fileName: file?.name,
      fileSize: file?.size,
      description: fields.description,
    }
  }
}
```

### Query string (GET/HEAD)

```typescript
@Controllable("/search")
export class SearchController {
  @Get("/")
  search(@Query() query: Record<string, string>) {
    // GET /search?q=hello&lang=fr
    // → req.query = { q: "hello", lang: "fr" }
    // → req.body = req.query (car GET)
    return query
  }
}
```

## Raw body access

For unrecognized `Content-Type`s, the body remains as a `Uint8Array`:

```typescript
@Controllable("/raw")
export class RawController {
  @Post("/data")
  receive(@Req() req: any) {
    if (!req.state.bodyParsed) {
      // Body non parsé → accès en brut
      const rawBody = req.body as Uint8Array
      return { length: rawBody.length }
    }
    return { parsed: req.body }
  }
}

---

[← plugins/](README.md) | [↑ plugins/](README.md) | [openapi.md →](openapi.md)
```
