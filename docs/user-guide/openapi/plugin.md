# OpenAPI plugin

> **Navigation:** [← OpenAPI](README.md) | [decorators →](../decorators/README.md)

The OpenAPI plugin wires documentation generation into the Raiton application.

## Why use it

Use it when your API must be explored by developers, tested from a documentation interface, or consumed by client generators.

## How to use it

Register the plugin during bootstrap, usually in `source/main.ts`:

```typescript
import { Application, openApiPlugin } from "raiton/framework"

const app = new Application({
  port: 5711,
  prefix: "/api"
})

app.register(openApiPlugin({
  route: "/docs",
  endpoint: "/docs/json",
  title: "Users API",
  version: "1.0.0"
}))
```

`route` designates the documentation page and `endpoint` the access point to the JSON document. The title and version appear in the contract's information.

Without a `ui` function, the plugin serves a **Redoc** interface by default. The same
document can be exported without starting the server:

```bash
raiton openapi export --out openapi.json
```

The `@Input`/`@Output` schemas (schema-first) replace the heuristics and
feed OpenAPI from the same definition as runtime validation.

## Describing routes

The plugin uses the metadata added with the decorators:

```typescript
import {
  ApiOperation,
  ApiResponse,
  ApiTags,
  Get
} from "raiton/framework"

@ApiTags("users")
class UserController {
  @Get("/users")
  @ApiOperation({ summary: "Lister les utilisateurs" })
  @ApiResponse(200, { description: "Liste retournée" })
  list() {
    return []
  }
}
```

See the [decorator index](../decorators/README.md) to document parameters, request bodies and error responses.

## Advantages

- centralized activation at startup
- documentation compatible with the OpenAPI ecosystem
- separation between plugin configuration and route metadata

## Drawbacks

- the documented API can drift if the decorators are not updated
- a public configuration can reveal internal endpoints
- complex schemas require more metadata

---

[← OpenAPI](README.md) | [decorators →](../decorators/README.md)
