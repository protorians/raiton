# `@ApiProperty()`

> **Navigation:** [← api-param](api-param.md) | [api-query →](api-query.md)

`@ApiProperty()` describes a DTO property for OpenAPI.

## Why use it

- document the objects returned or received
- enrich the generated schemas
- provide examples and constraints visible in the docs

## How to use it

- place the decorator on the properties of a DTO class
- specify the type, a description, an example or an array
- use it mostly on objects exposed in the public API

## Example

```typescript
import { ApiProperty } from "raiton/framework"

class UserDto {
  @ApiProperty({ example: "1" })
  id: string

  @ApiProperty({ example: "John Doe" })
  name: string
}
```

## Advantages

- clearer schemas
- good support for DTOs
- makes the documentation useful for the consumer

## Drawbacks

- requires maintaining the field descriptions
- can be superfluous on purely internal objects

---

[← api-param](api-param.md) | [api-query →](api-query.md)
