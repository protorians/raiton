# OpenAPI

> **Navigation:** [← security](../security.md) | [plugin →](plugin.md)

OpenAPI produces a documentation contract from the routes and metadata declared in your server.

## Pages

- [plugin.md](plugin.md): register and configure the OpenAPI plugin
- [../decorators/README.md](../decorators/README.md): describe routes, parameters, bodies and responses

## Why use it

- provide readable API documentation
- share a contract with consumers and client tools
- keep documentation close to the code that defines the actual behavior

## How to use it

1. register the OpenAPI plugin at application startup
2. add the OpenAPI decorators to controllers and important routes
3. expose the interface and the documentation JSON to the relevant teams

## Complete example

```typescript
import {
  ApiOperation,
  ApiResponse,
  ApiTags,
  Application,
  Get,
  openApiPlugin
} from "raiton/framework"

@ApiTags("users")
class UserController {
  @Get("/users/:id")
  @ApiOperation({ summary: "Récupérer un utilisateur" })
  @ApiResponse(200, { description: "Utilisateur trouvé" })
  async find() {
    return { id: "user-1" }
  }
}

const app = new Application({ port: 5711, prefix: "/api" })

app.register(openApiPlugin({
  route: "/docs",
  endpoint: "/docs/json",
  title: "Users API",
  version: "1.0.0"
}))
```

## Advantages

- automatically generated documentation
- shareable API contract
- consistency between implementation and documentation

## Drawbacks

- metadata must be maintained alongside routes
- an incomplete description produces incomplete documentation
- public exposure of the documentation must be controlled

---

[← security](../security.md) | [plugin →](plugin.md)
