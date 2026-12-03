# Parameter Decorators

**File:** `source/framework/decorators/parametrable.decorator.ts`
**Import:** `import { Param, Query, Body, Headers, Cookie, Req, Reply, UploadedFile, Parametrable } from "raiton/framework"`

> **Navigation:** [← controllable.md](controllable.md) | [↑ decorators/](README.md) | [injection.md →](injection.md)

These decorators inject parts of the request into the controller method parameters.

## `@Param(name?)`

Extracts a URL parameter (dynamic segment in the path):

```typescript
@Controllable("/users")
export class UserController {
  @Get("/:id")
  get(@Param("id") id: string) {
    return { id }
  }

  @Get("/:organization/:project")
  getProject(
    @Param("organization") org: string,
    @Param("project") project: string,
  ) {
    return { org, project }
  }
}
```

## `@Query(name?)`

Extracts a query string parameter (`?key=value`):

```typescript
@Controllable("/users")
export class UserController {
  @Get("/")
  list(
    @Query("page") page: string = "1",
    @Query("limit") limit: string = "10",
    @Query("search") search?: string,
  ) {
    // GET /users?page=2&limit=20&search=alice
    // → page="2", limit="20", search="alice"
    return { page, limit, search }
  }
}
```

**Without an explicit name** — receives the complete object:

```typescript
@Controllable("/search")
export class SearchController {
  @Get("/")
  search(@Query() query: Record<string, string>) {
    // GET /search?q=hello&lang=fr
    // → query = { q: "hello", lang: "fr" }
    return query
  }
}
```

## `@Body()`

Injects the request body. Depends on `bodyParserPlugin` (enabled automatically).

```typescript
@Controllable("/users")
export class UserController {
  @Post("/")
  create(@Body() data: { name: string; email: string }) {
    // POST /users avec JSON {"name": "Alice", "email": "alice@example.com"}
    // → data = { name: "Alice", email: "alice@example.com" }
    return { success: true, data }
  }
}
```

With a DTO for automatic validation:

```typescript
import { DataTransferObject } from "raiton/framework"
import { IsString, IsEmail, IsNotEmpty } from "class-validator"

class CreateUserDto extends DataTransferObject {
  @IsString() @IsNotEmpty()
  name!: string

  @IsEmail()
  email!: string
}

@Controllable("/users")
export class UserController {
  @Post("/")
  create(@Body() data: CreateUserDto) {
    // data est automatiquement validé via class-validator
    return { success: true, data }
  }
}
```

## `@Headers(name?)`

Extracts an HTTP header:

```typescript
@Controllable("/auth")
export class AuthController {
  @Get("/me")
  me(@Headers("authorization") token: string) {
    // GET /auth/me avec en-tête "Authorization: Bearer xxx"
    // → token = "Bearer xxx"
    return { token }
  }
}
```

**Without an explicit name** — receives all headers:

```typescript
@Controllable("/debug")
export class DebugController {
  @Get("/headers")
  headers(@Headers() headers: Record<string, string>) {
    return headers
  }
}
```

## `@Cookie(name?)`

Extracts a specific cookie:

```typescript
@Controllable("/session")
export class SessionController {
  @Get("/")
  get(@Cookie("sessionId") sessionId: string) {
    return { sessionId }
  }
}
```

## `@Req()`

Injects the raw request object (native wrapper):

```typescript
import type { RequestInterface } from "raiton/types"

@Controllable("/debug")
export class DebugController {
  @Get("/req")
  debug(@Req() req: RequestInterface) {
    return {
      method: req.method,
      url: req.url,
      headers: Object.fromEntries(req.headers),
    }
  }
}
```

## `@Reply()`

Injects the raw response object (native wrapper):

```typescript
import type { ReplyInterface } from "raiton/types"

@Controllable("/custom")
export class CustomController {
  @Get("/download")
  download(@Reply() reply: ReplyInterface) {
    reply.type("application/pdf")
    reply.header("Content-Disposition", "attachment; filename=doc.pdf")
    reply.send(Buffer.from("PDF content"))
  }
}
```

## `@UploadedFile(name?)`

Extracts an uploaded file (via `multipart/form-data`):

```typescript
@Controllable("/files")
export class FileController {
  @Post("/upload")
  upload(@UploadedFile("avatar") file: { name: string; type: string; size: number; buffer: Buffer }) {
    // POST /files/upload avec FormData { avatar: <fichier> }
    return {
      name: file.name,
      type: file.type,
      size: file.size,
    }
  }

  @Post("/upload-multiple")
  uploadMultiple(@UploadedFile() files: Record<string, any>) {
    // Tous les fichiers uploadés
    return files
  }
}
```

## Combined usage

```typescript
@Controllable("/posts")
export class PostController {
  @Post("/:id/comment")
  addComment(
    @Param("id") postId: string,
    @Body() comment: { text: string },
    @Query("notify") notify?: string,
    @Headers("authorization") auth?: string,
    @Cookie("locale") locale?: string,
  ) {
    return { postId, comment, notify, auth, locale }
  }
}
```

## `Parametrable` enum

```typescript
enum Parametrable {
  PARAM = "param",
  BODY = "body",
  QUERY = "query",
  HEADER = "header",
  COOKIE = "cookie",
  REQ = "req",
  REPLY = "reply",
  UPLOAD_FILE = "upload_file",
  CUSTOM = "custom",
}
```

Used internally by the decorators to store metadata.

---

[← controllable.md](controllable.md) | [↑ decorators/](README.md) | [injection.md →](injection.md)
