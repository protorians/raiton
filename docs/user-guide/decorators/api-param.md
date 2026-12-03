# `@ApiParam()`

> **Navigation:** [← api-body](api-body.md) | [api-property →](api-property.md)

`@ApiParam()` adds extra parameter metadata to the OpenAPI documentation.

## Why use it

- describe a parameter precisely
- document path, query, header or cookie parameters
- complement the application parameter decorators

## How to use it

- place the decorator on a method
- give the parameter name and its location
- pair it with the `@Param()`, `@Query()` or `@Headers()` decorators

## Example

```typescript
import { ApiParam, Controllable, Get, Param } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/:id")
  @ApiParam("id", { in: "path", required: true, description: "Identifiant utilisateur" })
  getOne(@Param("id") id: string) {
    return { id }
  }
}
```

## Advantages

- more precise documentation
- useful for route values
- improves schema generation

## Drawbacks

- adds a metadata layer
- can duplicate TypeScript typing

---

[← api-body](api-body.md) | [api-property →](api-property.md)
