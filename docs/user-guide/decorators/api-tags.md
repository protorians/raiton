# `@ApiTags()`

> **Navigation:** [← socket](socket.md) | [api-operation →](api-operation.md)

`@ApiTags()` groups a controller or a route under one or more OpenAPI tags.

## Why use it

- classify routes in the documentation
- make reading the API faster
- add a business description to route groups

## How to use it

- place the decorator on a class or a method
- pass one or more tags
- combine it with `@ApiOperation()` and `@ApiResponse()`

## Example

```typescript
import { ApiTags, Controllable, Get } from "raiton/framework"

@ApiTags("Users")
@Controllable("/users")
export class UsersController {
  @Get("/")
  list() {
    return []
  }
}
```

## Advantages

- better organized documentation
- simple classification
- compatible with OpenAPI generators

## Drawbacks

- has no direct runtime effect
- can be forgotten if you document afterwards

---

[← socket](socket.md) | [api-operation →](api-operation.md)
