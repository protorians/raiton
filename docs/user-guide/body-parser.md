# Body Parser

> **Navigation:** [← plugins](plugins.md) | [security →](security.md)

The body parser reads and transforms the data received by a request.

## What it handles

- JSON
- form-urlencoded
- multipart/form-data
- plain text

## Why use it

- easily access `@Body()`
- process files sent by form

## How to use it

The plugin is generally enabled automatically, but you can document it as part of the standard flow.

```typescript
app.register(bodyParserPlugin())
```

## `@Body()` and DTOs

The body parser fills `context.req.body` with the parsed payload. Then,
the router instantiates the type declared on the `@Body()` argument. The DTO must
extend `DataTransferObject`, which copies the body onto the instance.

```typescript
import { Body, Controllable, Post, DataTransferObject } from "raiton/framework"

class CreateUserDto extends DataTransferObject {
  name!: string
}

@Controllable("/users")
export class UsersController {
  @Post("/")
  create(@Body() payload: CreateUserDto) {
    // payload.name est renseigné
    return payload
  }
}
```

A `POST` without a body produces an empty DTO (`{}`) rather than an error, with
no constructor to write in the DTO.

## Advantages

- makes payloads directly usable in controllers
- handles several common formats
- `@Body()` DTOs hydrated via `DataTransferObject`

## Limitations

- multipart parsing adds cost
- payload sizes must be kept under control

---

[← plugins](plugins.md) | [security →](security.md)
