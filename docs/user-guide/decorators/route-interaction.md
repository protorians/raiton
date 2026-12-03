# `@RouteInteraction()`

> **Navigation:** [← api-query](api-query.md) | [guard →](guard.md)

`@RouteInteraction()` associates a textual description with a route.

## Why use it

- describe the business meaning of a route
- enrich internal inspection and some metadata outputs
- keep a readable trace of the application flow

## How to use it

- place the decorator on a route method
- use placeholders such as `[user.firstname]`
- let the engine resolve the string with the context

## Example

```typescript
import { Controllable, Get, RouteInteraction } from "raiton/framework"

@Controllable("/auth")
export class AuthController {
  @Get("/sign-in")
  @RouteInteraction("[user.firstname] est désormais connecté")
  signIn() {
    return { ok: true }
  }
}
```

## Advantages

- explicit business description
- useful for inspection
- very readable in business use cases

## Drawbacks

- does not influence the HTTP logic
- mostly useful if you consume this metadata

---

[← api-query](api-query.md) | [guard →](guard.md)
