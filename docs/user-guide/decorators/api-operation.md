# `@ApiOperation()`

> **Navigation:** [← api-tags](api-tags.md) | [api-response →](api-response.md)

`@ApiOperation()` describes an OpenAPI operation on a method.

## Why use it

- summarize the intent of a route
- enrich the generated documentation
- give a readable label to API consumers

## How to use it

- place the decorator on a method
- fill in `summary`, `description` or `operationId`
- stay consistent with the business name of the route

## Example

```typescript
import { ApiOperation, Controllable, Get } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  @ApiOperation({ summary: "Liste les utilisateurs" })
  list() {
    return []
  }
}
```

## Advantages

- easier to understand API
- cleaner documentation
- simple to maintain

## Drawbacks

- purely documentary
- can be redundant if the method name is already clear

---

[← api-tags](api-tags.md) | [api-response →](api-response.md)
