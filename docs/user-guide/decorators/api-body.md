# `@ApiBody()`

> **Navigation:** [← api-response](api-response.md) | [api-param →](api-param.md)

`@ApiBody()` describes a request body for OpenAPI.

## Why use it

- document the expected payload
- clarify input schemas
- complete automatic detection when it is not enough

## How to use it

- place the decorator on a method
- pass the body type, a description and the `required` status
- combine it with `@Body()` in the handler signature

## Example

```typescript
import { ApiBody, Body, Controllable, Post } from "raiton/framework"

@Controllable("/users")
export class UsersController {
  @Post("/")
  @ApiBody({ name: "string" }, "Données du nouvel utilisateur")
  create(@Body() payload: { name: string }) {
    return payload
  }
}
```

## DTOs and validation

A DTO must **always** extend `DataTransferObject` (`raiton/framework`).
The router instantiates the `@Body()` argument type and passes it the parsed
body; `DataTransferObject` then copies its fields. `class-validator`
validation runs automatically before the handler is called.

```typescript
import { IsNotEmpty, IsString } from "class-validator"
import { ApiBody, Body, Controllable, Post, DataTransferObject } from "raiton/framework"

class CreateUserDto extends DataTransferObject {
  @IsString()
  @IsNotEmpty()
  name!: string
}

@Controllable("/users")
export class UsersController {
  @Post("/")
  @ApiBody({ type: CreateUserDto })
  create(@Body() payload: CreateUserDto) {
    return payload
  }
}
```

- **Do not define a constructor** in the DTO: `DataTransferObject` already
  handles copying the body and tolerates a missing body (empty DTO). Writing
  `constructor(data) { super(data ?? {}) }` is unnecessary.
- The DTO exposes `payload.validation()` for manual validation.

## Advantages

- clearer input contracts
- useful for DTOs
- improves OpenAPI generation

## Drawbacks

- requires keeping the docs in sync with the code
- can be redundant if the types are already very explicit

---

[← api-response](api-response.md) | [api-param →](api-param.md)
