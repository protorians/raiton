# Schema-first contracts

A single definition feeds runtime validation, TypeScript types, OpenAPI and the generated client.

## Declaring a contract

```ts
import {t} from "raiton/contracts"

export const CreateUser = t.object({
  email: t.string().email(),
  name: t.string().min(2),
  age: t.integer().min(0).optional(),
})

export type CreateUser = t.infer<typeof CreateUser>
```

## Wiring a route

```ts
import {Body, Controllable, Post} from "raiton/framework"
import {Input, Output, t} from "raiton/contracts"

const User = t.object({id: t.string(), name: t.string()})

@Controllable("/users")
export class UsersController {
  @Post("/")
  @Input(CreateUser)
  @Output(User)
  create(@Body() input: CreateUser) {
    return this.users.create(input)
  }
}
```

## Stable error

Invalid input never runs the handler:

```json
{
  "error": true,
  "code": "VALIDATION_ERROR",
  "message": "Invalid request",
  "statusCode": 400,
  "details": [{"path": "email", "code": "invalid_format", "message": "Expected string to match 'email' format"}],
  "docsUrl": "https://github.com/protorians/raiton/blob/main/docs/user-guide/recipes/contracts.md"
}
```

## Output validation

- `validation.responses: "auto"` (default): enabled in development, disabled in production.
- `true` / `false`: forces the behavior.
- In development, a mismatch returns `OUTPUT_VALIDATION_ERROR` with the route and the faulty field.
- In production, no cost is added.

## OpenAPI and client

```bash
raiton openapi export --out openapi.json
raiton client --out ./sdk
```

The OpenAPI input/output schemas come from the same `@Input`/`@Output`. The generated client never uses `any`: unknown schemas become `unknown`.
