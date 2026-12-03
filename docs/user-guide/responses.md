# Responses

> **Navigation:** [← middleware](middleware.md) | [plugins →](plugins.md)

Raiton can return a response in several ways:
- a plain object
- an HTTP exception
- a structured response

## Plain response

The most common case is to return an object.

```typescript
@Get("/users")
list() {
  return {
    ok: true,
    service: "raiton-api"
  }
}
```

Why use it
- it is the simplest form
- the framework serializes it to JSON automatically

Advantages
- quick to write
- readable

Limitations
- little control over the final format if the response is not standardized

## Structured response

For consistent APIs, it is useful to standardize the response shape.

```typescript
return {
  statusCode: 200,
  error: false,
  message: "OK",
  data: {
    id: "1",
    name: "John Doe"
  }
}
```

Why use it
- standardize responses
- make frontend integration easier

Advantages
- predictable format
- simpler to consume

Limitations
- a bit more verbose

## HTTP errors

When the resource does not exist or a business rule fails, return an explicit error.

```typescript
import { HttpException, HttpStatus } from "raiton/framework"

@Get("/:id")
getOne(@Param("id") id: string) {
  if (id !== "1") {
    throw new HttpException("Utilisateur introuvable", HttpStatus.NOT_FOUND)
  }

  return { id: "1", name: "John Doe" }
}
```

## Text or binary responses

When you need to return something other than JSON, use the raw `reply`.

```typescript
@Get("/export")
export(@Reply() reply: any) {
  reply.type("text/csv")
  return reply.send("id,name\n1,John Doe")
}
```

## Tips

- keep a stable response format
- use exceptions for business errors
- reserve `reply` for cases where JSON is not enough

---

[← middleware](middleware.md) | [plugins →](plugins.md)
