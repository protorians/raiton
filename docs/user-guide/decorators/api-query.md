# `@ApiQuery()`

> **Navigation:** [← api-property](api-property.md) | [route-interaction →](route-interaction.md)

`@ApiQuery()` is an OpenAPI shortcut for describing a query string parameter.

## Why use it

- document filters and search options
- make GET requests more explicit
- avoid re-describing a `query` parameter by hand

## How to use it

- place the decorator on a method
- give the parameter name and the expected options
- pair it with `@Query()` in the signature

## Example

```typescript
import { ApiQuery, Controllable, Get, Query } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/")
  @ApiQuery("page", { description: "Numéro de page", required: false })
  list(@Query("page") page?: string) {
    return { page }
  }
}
```

## Advantages

- concise documentation
- a good complement to `@Query()`
- useful for API filters

## Drawbacks

- purely documentary
- requires synchronization with the handler

---

[← api-property](api-property.md) | [route-interaction →](route-interaction.md)
