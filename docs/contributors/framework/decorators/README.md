# Decorators

**Files:** `source/framework/decorators/`
**Import:** `import { ... } from "raiton/framework"`

> **Navigation:** [← framework/](../README.md) | [↑ framework/](../README.md) | [controllable.md →](controllable.md)

## Table of contents

| File | Description |
|---------|-------------|
| [controllable.md](controllable.md) | `@Controllable`, `@Get`, `@Post`, `@Put`, `@Delete`... |
| [parametrable.md](parametrable.md) | `@Param`, `@Query`, `@Body`, `@Headers`, `@Req`... |
| [injection.md](injection.md) | `@Injectable`, `@Inject` |
| [middleware.md](middleware.md) | `@Middleware` |
| [socket.md](socket.md) | `@Socket`, `@OnSocketConnect`, `@OnSocketMessage`... |
| [openapi.md](openapi.md) | `@ApiTags`, `@ApiOperation`, `@ApiResponse`... |
| [scheduler.md](scheduler.md) | `@Scheduler`, `@Cron`, `@Every`, `@Timeout`, `@Task` |
| [event.md](event.md) | `@EventSubscriber`, `@OnEvent` |
| `plugin.decorator.ts` | `@Plugin` (class) — plugin via the `.plugin.ts` artifact |

The decorators rely on `reflect-metadata` and on `experimentalDecorators: true` + `emitDecoratorMetadata: true` in `tsconfig.json`.

## Summary table

| Decorator | Target | Description | Details |
|-----------|-------|-------------|---------|
| `@Controllable` | Class | Declares a REST controller | [View](controllable.md) |
| `@Get`/`@Post`/... | Method | HTTP route | [View](controllable.md) |
| `@Version` | Class/method | API version for a controller or route | [View](controllable.md) |
| `@VersionRedirect` | Class/method | Redirect one version to another | [View](controllable.md) |
| `@Param`/`@Query`/`@Body`... | Parameter | Parameter injection | [View](parametrable.md) |
| `@Injectable` | Class | DI registration | [View](injection.md) |
| `@Inject` | Constructor/property | Dependency injection | [View](injection.md) |
| `@Middleware` | Class/method | Middleware on controller/route | [View](middleware.md) |
| `@Cache` | Method | Route response cache | [View](../cache/cache.md) |
| `@Socket` | Class | Socket handler | [View](socket.md) |
| `@OnSocket*` | Method | Socket event | [View](socket.md) |
| `@ApiTags` | Class/method | OpenAPI tag | [View](openapi.md) |
| `@ApiOperation` | Method | Operation description | [View](openapi.md) |
| `@ApiParam`/`@ApiQuery` | Method | OpenAPI parameter | [View](openapi.md) |
| `@ApiBody` | Method | OpenAPI body | [View](openapi.md) |
| `@ApiSecurity` | Class/method | OpenAPI security | [View](openapi.md) |
| `@ApiResponse` | Method | OpenAPI response | [View](openapi.md) |
| `@ApiOkResponse` | Method | 200 shortcut | [View](openapi.md) |
| `@ApiCreatedResponse` | Method | 201 shortcut | [View](openapi.md) |
| `@ApiBadRequestResponse` | Method | 400 shortcut | [View](openapi.md) |
| `@ApiUnauthorizedResponse` | Method | 401 shortcut | [View](openapi.md) |
| `@ApiForbiddenResponse` | Method | 403 shortcut | [View](openapi.md) |
| `@ApiNotFoundResponse` | Method | 404 shortcut | [View](openapi.md) |
| `@ApiInternalServerErrorResponse` | Method | 500 shortcut | [View](openapi.md) |
| `@RouteInteraction` | Method | Interaction description | [View](openapi.md) |
| `@Scheduler` | Class | Scheduled jobs container | [View](scheduler.md) |
| `@Cron`/`@Every`/`@Timeout` | Method | Job scheduling | [View](scheduler.md) |
| `@Task` | Method | Named task (dispatch/enqueue) | [View](scheduler.md) |
| `@EventSubscriber` | Class | Event subscriber (DI singleton) | [View](event.md) |
| `@OnEvent` | Method | Handler for an event contract/name | [View](event.md) |
| `@Plugin` | Class | Injectable plugin discovered via `.plugin.ts` | [View](../../../user-guide/decorators/plugin.md) |

## General rules

1. **`experimentalDecorators` and `emitDecoratorMetadata`** must be enabled in `tsconfig.json`
2. **`reflect-metadata`** must be imported once at the entry point:
   ```typescript
   import "reflect-metadata"
   ```
3. Parameter decorators (`@Param`, `@Query`...) must be used **after** the route decorator (`@Get`, `@Post`...)
4. The order of decorators on a method does not matter

---

[← framework/](../README.md) | [↑ framework/](../README.md) | [controllable.md →](controllable.md)
