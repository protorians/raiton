# API responses

> **Navigation:** [← routes](routes.md) | [example →](example.md)

A route can return a simple object or a more structured response, depending on your API convention.

## Why use it

- make errors explicit
- standardize the shape of responses
- make consumption easier on the client side

## How to use it

- return a consistent object from your handlers
- include a `statusCode` if you standardize outputs
- use the OpenAPI decorators when you want to document these statuses

## Example

```typescript
import { Controllable, Get, Param } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/:id")
  getOne(@Param("id") id: string) {
    if (id !== "1") {
      return {
        error: true,
        statusCode: 404,
        message: "Utilisateur introuvable"
      }
    }

    return {
      error: false,
      statusCode: 200,
      data: { id: "1", name: "John Doe" }
    }
  }
}
```

## Advantages

- readable contract
- better support for error cases
- consistent for consumers

## Drawbacks

- requires choosing a response convention
- may duplicate statuses already handled by the framework

---

[← routes](routes.md) | [example →](example.md)
