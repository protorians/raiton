# Injection Decorators

**File:** `source/framework/decorators/injection.decorator.ts`
**Import:** `import { Injectable, Inject } from "raiton/framework"`

> **Navigation:** [← parametrable.md](parametrable.md) | [↑ decorators/](README.md) | [middleware.md →](middleware.md)

## `@Injectable(lifetime?, name?, scope?)`

Registers a class in the DI container.

```typescript
import { Injectable } from "raiton/framework"
import { LifetimeEnum } from "@protorians/core"

// Singleton — une seule instance pour toute l'application
@Injectable(LifetimeEnum.SINGLETON)
class DatabaseService {
  connect() { /* ... */ }
}

// Transient — nouvelle instance à chaque injection
@Injectable(LifetimeEnum.TRANSIENT)
class MailService {
  send(email: string) { /* ... */ }
}

// Avec nom personnalisé
@Injectable(LifetimeEnum.SINGLETON, "cache")
class RedisCache {
  get(key: string) { /* ... */ }
}

// Avec scope symbol (isolation)
const adminScope = Symbol("admin")
@Injectable(LifetimeEnum.SINGLETON, "adminConfig", adminScope)
class AdminConfig {
  // Accessible uniquement avec le scope admin
}
```

**How it works internally:**

```typescript
// Ce que @Injectable(LifetimeEnum.SINGLETON, "db") produit :
const metadata = {
  name: "db",
  construct: DatabaseService,
  lifetime: LifetimeEnum.SINGLETON,
  scope: undefined,
}
Reflect.defineMetadata(METADATA_KEYS.CONTAINER, metadata, target)
Injection.registry("db", DatabaseService, LifetimeEnum.SINGLETON)
```

## `@Inject(token?)`

Injects a dependency into a constructor parameter or a property.

### Constructor injection

```typescript
@Injectable(LifetimeEnum.TRANSIENT)
class UserService {
  constructor(
    @Inject() private db: DatabaseService,           // Résolution par type
    @Inject("cache") private cache: RedisCache,       // Résolution par nom
    @Inject() private config: AppConfig,
  ) {}
}
```

### Property injection

```typescript
@Injectable(LifetimeEnum.TRANSIENT)
class UserController {
  @Inject() private userService!: UserService

  @Inject("cache")
  private cache!: RedisCache
}
```

### Resolution without arguments

When `@Inject()` is used without an argument, the type is inferred automatically:

- **Constructor**: via `design:paramtypes` (TypeScript emits the native type)
- **Property**: via `design:type` (requires `emitDecoratorMetadata: true`)

```typescript
// Avec emitDecoratorMetadata: true
class UserController {
  constructor(
    @Inject() private db: DatabaseService,  // design:paramtypes[0] = DatabaseService
  ) {}

  @Inject()
  private repo!: UserRepository  // design:type = UserRepository
}
```

## Full lifecycle

```typescript
@Injectable(LifetimeEnum.SINGLETON)
class DatabaseService {
  private connection: any

  // Appelé après la création
  onInit() {
    console.log("Initialisation...")
  }

  // Appelé après injection des propriétés
  onMount() {
    this.connection = createConnection()
    console.log("Prêt")
  }

  // Appelé lors de Injection.shutdown()
  async onUnmount() {
    await this.connection.close()
    console.log("Fermé")
  }
}

@Injectable(LifetimeEnum.TRANSIENT)
class UserService {
  constructor(@Inject() private db: DatabaseService) {}

  getUsers() {
    return this.db.query("SELECT * FROM users")
  }
}
```

## Example: service + controller

```typescript
import { Injectable, Inject, Controllable, Get, Param } from "raiton/framework"

// Service (singleton)
@Injectable(LifetimeEnum.SINGLETON)
class TodoService {
  private todos = [{ id: 1, title: "Apprendre Raiton" }]
  private nextId = 2

  findAll() { return this.todos }
  findById(id: number) { return this.todos.find(t => t.id === id) }
  create(title: string) {
    const todo = { id: this.nextId++, title }
    this.todos.push(todo)
    return todo
  }
}

// Contrôleur (transient — nouvelle instance par requête)
@Controllable("/todos")
export class TodoController {
  constructor(@Inject() private service: TodoService) {}

  @Get("/")
  list() {
    return this.service.findAll()
  }

  @Get("/:id")
  get(@Param("id") id: string) {
    return this.service.findById(Number(id))
  }
}
```

## Important rules

1. **Always import `reflect-metadata`** at the application entry point
2. **`emitDecoratorMetadata: true`** required in `tsconfig.json` for automatic type inference
3. If inference fails, use the explicit token: `@Inject("nomDuService")`
4. The default name is the class name in **camelCase**: `DatabaseService` → `databaseService`
5. Circular dependencies are detected and raise a `Throwable`

---

[← parametrable.md](parametrable.md) | [↑ decorators/](README.md) | [middleware.md →](middleware.md)
