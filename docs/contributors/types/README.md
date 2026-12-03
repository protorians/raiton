# Type System

**Folder:** `source/types/`
**Import:** `import { ... } from "raiton/types"` or `import type { ... } from "raiton/types"`

> **Navigation:** [← contributor docs](../README.md) | [↑ Index](../README.md)

## Table of contents

- [Complete list of type files](#complete-list)
- [Key interfaces](#key-interfaces)
  - [ApplicationConfigInterface](#applicationconfiginterface)
  - [ThreadInterface](#threadinterface)
  - [ContextInterface](#contextinterface)
  - [MiddlewareParametersInterface](#middlewareparametersinterface)
  - [ContainerDefinitionInterface](#containerdefinitioninterface)
  - [PluginInterface](#plugininterface)
  - [ControllerMetaInterface](#controllermetainterface)
  - [ConfigurableInterface](#configurableinterface)
- [Export map](#export-map)

29 type files in `source/types/`, all re-exported via `source/types/index.ts`.

## Complete list

| File | Main interface(s) |
|---------|---------------------------|
| `application.ts` | `ApplicationInterface`, `ApplicationConfigInterface` |
| `artifact.ts` | Artifact types |
| `builder.ts` | `BuilderInterface`, `BuilderConfigInterface` |
| `config.ts` | `ConfigurableInterface` |
| `contruct.ts` | `ConstructorType<T>` |
| `controller.ts` | `ControllerMetaInterface`, `RouteMetaInterface`, `RouteDecoratorCallable` |
| `core.ts` | `ContextInterface`, `RaitonCoreInterface` |
| `directory.ts` | Directory types |
| `encryption.ts` | `EncryptionResultType`, `DerivationOptionsInterface`, `ScryptOptionsInterface` |
| `generic.ts` | Generic types |
| `guard.ts` | Guard types |
| `http-responses.ts` | HTTP response types |
| `injection.ts` | `ContainerDefinitionInterface` |
| `lifecycle.ts` | Lifecycle types |
| `middleware.ts` | `MiddlewareType`, `MiddlewareCallable`, `MiddlewareParametersInterface` |
| `parseable.ts` | Parsing types |
| `plugin.ts` | `PluginInterface` |
| `raiton.ts` | Static types |
| `responses.ts` | Response types |
| `router.ts` | Routing types |
| `runtime.ts` | `RuntimeAdapterInterface`, `RuntimeServerInterface`, `RuntimeHandlerCallable` |
| `scheme.ts` | Schema types |
| `server.ts` | Server types |
| `socket.ts` | `SocketEventType` |
| `thread.ts` | `ThreadInterface`, `ThreadOptionsInterface`, `ThreadSetupOptionsInterface` |
| `utilities.ts` | Utility types |
| `values.ts` | Value types |
| *(other files)* | |

## Key interfaces

### `ApplicationConfigInterface`

```typescript
interface ApplicationConfigInterface {
  port?: number
  hostname?: string
  protocole?: string
  pathname?: string
  prefix?: string
  develop?: boolean
  verbose?: boolean
  workdir?: string
}
```

### `ThreadInterface`

```typescript
interface ThreadInterface {
  application: ApplicationInterface | null
  runtime: RuntimeAdapterInterface | null
  runtimeServer: RuntimeServerInterface | null
  readonly appDir: string
  readonly builder: BuilderInterface

  setup(options: ThreadSetupOptionsInterface): this
  run(): Promise<this>
  stop(): Promise<void>
  restart(): void
  sleep(ms: number): Promise<unknown>
  wait(condition: ThreadWaitCallable): Promise<void>
}
```

### `ContextInterface`

```typescript
interface ContextInterface {
  req: any
  reply: any
  state: Record<string, any>
  params?: Record<string, string>
  send?: (data: any) => void
}
```

### `MiddlewareParametersInterface`

```typescript
interface MiddlewareParametersInterface {
  context: RequestContext
  next: () => Promise<any>
}
```

### `ContainerDefinitionInterface`

```typescript
interface ContainerDefinitionInterface {
  name: string
  construct: ConstructorType
  lifetime: LifetimeEnum
  scope?: Symbol
}
```

### `PluginInterface`

```typescript
interface PluginInterface {
  name: string
  setup: (scope: PluginScope) => void
}
```

### `ControllerMetaInterface`

```typescript
interface ControllerMetaInterface {
  prefix: string
  routes: RouteMetaInterface[]
  middlewares: Record<string, any>
}
```

### `RouteMetaInterface`

```typescript
interface RouteMetaInterface {
  method: HttpMethod
  path: string
  propertyKey: string
}
```

### `ConstructorType`

```typescript
type ConstructorType<T = any> = new (...args: any[]) => T
```

### `ConfigurableInterface`

```typescript
interface ConfigurableInterface {
  rootDir?: string
  version?: string
  port?: number
  hostname?: string
  protocole?: string
  pathname?: string
  artifacts?: { types: string[] }
}
```

## Export map

```typescript
// source/types/index.ts
export type * from './config'
export type * from './builder'
export type * from './thread'
export type * from './guard'
export type * from './contruct'
export type * from './directory'
export type * from './encryption'
export type * from './generic'
export type * from './parseable'
export type * from './values'
export type * from './utilities'
export type * from './artifact'
export type * from './middleware'
export type * from './core'
export type * from './plugin'
export type * from './runtime'
export type * from './router'
export type * from './controller'
export type * from './socket'
export type * from './injection'
export type * from './responses'
export type * from './server'
export type * from './raiton'
export type * from './lifecycle'
```

---

[← docs/](../README.md) | [↑ Index](../README.md)
