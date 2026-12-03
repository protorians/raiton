# Parameter decorators

> **Navigation:** [← routes](routes.md) | [injection →](injection.md)

Parameter decorators let you extract request data into a method's arguments.

## Related decorators

- `@Param()`
- `@Query()`
- `@Body()`
- `@Headers()`
- `@Reply()`
- `@Req()`
- `@Cookie()`
- `@UploadedFile()`

## Why use it

- avoid handling the request by hand
- make method signatures clearer
- target the desired data source directly

## How to use it

- decorate each argument with the expected source
- provide a key when targeting a specific value
- keep `@Reply()` and `@Req()` for low-level needs

## Example

```typescript
import { Controllable, Get, Param, Query } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Get("/:id")
  getOne(@Param("id") id: string, @Query("verbose") verbose?: string) {
    return { id, verbose }
  }
}
```

## Advantages

- expressive code
- targeted extraction
- less repetitive logic in handlers

## Drawbacks

- can fragment the signature if overused
- depends on the `design:paramtypes` metadata

---

[← routes](routes.md) | [injection →](injection.md)
