# `@ApiResponse()`

> **Navigation:** [← api-operation](api-operation.md) | [api-body →](api-body.md)

`@ApiResponse()` declares the OpenAPI responses of a route.

## Why use it

- document the possible statuses of an endpoint
- describe the return schemas
- make expected errors visible in OpenAPI

## How to use it

- place the decorator on a method
- provide a `status` and a description
- use the shortcuts such as `@ApiOkResponse()` or `@ApiNotFoundResponse()`

## Example

```typescript
import { ApiOkResponse, ApiNotFoundResponse, Controllable, Get } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/:id")
  @ApiOkResponse("Utilisateur trouvé")
  @ApiNotFoundResponse("Utilisateur introuvable")
  getOne() {
    return null
  }
}
```

## Advantages

- more reliable output documentation
- better readability of error cases
- compatible with OpenAPI tools

## Drawbacks

- does not implement validation itself
- can duplicate statuses already handled in the code

---

[← api-operation](api-operation.md) | [api-body →](api-body.md)
