# Dependency Injection

**File:** `source/core/injection/injection.ts`
**Import:** `import { Injection } from "raiton/core"`

> **Navigation:** [← controller.md](controller.md) | [↑ core/](README.md) | [plugin-scope.md →](plugin-scope.md)

Complete DI container with singleton and transient support, circular dependency
detection and lifecycle.

## Concepts

### Lifecycle scopes (`LifetimeEnum` from `@protorians/core`)

| Scope | Behavior |
|-------|-------------|
| `SINGLETON` | A single instance per scope (`Symbol`). Reused on every resolution. |
| `TRANSIENT` | A new instance on every resolution. |

## Static methods

### `Injection.registry(name, construct, lifetime?, scope?)`

Register a class in the container:

```typescript
import { Injection } from "raiton/core"
import { LifetimeEnum } from "@protorians/core"

// Singleton (par défaut)
Injection.registry("database", DatabaseService, LifetimeEnum.SINGLETON)

// Transient — nouvelle instance à chaque fois
Injection.registry("mailer", MailService, LifetimeEnum.TRANSIENT)

// Avec scope personnalisé
const adminScope = Symbol("admin")
Injection.registry("config", AppConfig, LifetimeEnum.SINGLETON, adminScope)
```

### `Injection.get(name, scope?)`

Resolve a dependency:

```typescript
const db = Injection.get<DatabaseService>("database")
const config = Injection.get<AppConfig>("config", adminScope)
```

### `Injection.has(name)`

Check whether a dependency is registered:

```typescript
if (Injection.has("database")) {
  const db = Injection.get("database")
}
```

### `Injection.resolve(construct)`

Resolve a dependency from the constructor (uses `@Injectable` metadata):

```typescript
const controller = Injection.resolve(UserController)
```

### `Injection.clear()`

Clear the container:

```typescript
Injection.clear() // Vide classes, instances, dépendants et chemins d'artifacts
```

### `Injection.shutdown()`

Stop the container: calls `onUnmount()` on all instances, then `clear()`.

```typescript
await Injection.shutdown()
```

## Decorators

### `@Injectable(lifetime?, name?, scope?)`

Automatically registers a class in the DI container:

```typescript
import { Injectable } from "raiton/framework"
import { LifetimeEnum } from "@protorians/core"

@Injectable(LifetimeEnum.SINGLETON, "myService")
class MyService {
  getData() { return "data" }
}

// Équivalent à :
Injection.registry("myService", MyService, LifetimeEnum.SINGLETON)
```

If `name` is omitted, the class name is used (in camelCase).

### `@Inject(token?)`

Injects a dependency into a constructor parameter or a property:

```typescript
// Injection dans le constructeur
class UserService {
  constructor(
    @Inject() private db: DatabaseService,
    @Inject("config") private config: AppConfig,
  ) {}
}

// Injection dans une propriété
class UserController {
  @Inject() private userService!: UserService
}
```

**Behavior:**
- Without an argument (`@Inject()`): the type is inferred from `design:paramtypes` (constructor) or `design:type` (property).
- With an argument (`@Inject("name")`): resolves by the given name.

## Dependency resolution

### Argument resolution order

```typescript
class MyService {
  constructor(
    @Inject() private db: DatabaseService,  // 1. Token explicite via métadonnée
    private config: AppConfig,              // 2. design:paramtypes
    private flag: boolean,                  // 3. undefined si non trouvé
  ) {}
}
```

### Circular dependency detection

```typescript
class A { constructor(@Inject() private b: B) {} }
class B { constructor(@Inject() private a: A) {} }

Injection.get("a")
// → Throwable: "Circular dependency detected: a -> b -> a"
```

## Instance lifecycle

If an instance has these methods, they are called automatically:

| Method | Call timing |
|---------|---------------|
| `onInit()` | After the instance is created (before `onMount`) |
| `onMount()` | After property injection |
| `onUnmount()` | During `Injection.shutdown()` |

```typescript
@Injectable(LifetimeEnum.SINGLETON)
class DatabaseService {
  private connection: any

  onInit() {
    console.log("DatabaseService initialisé")
  }

  onMount() {
    this.connection = createConnection()
  }

  async onUnmount() {
    await this.connection.close()
    console.log("DatabaseService fermé")
  }
}
```

## Complete example

```typescript
import "reflect-metadata"
import { Injectable, Inject, Controllable, Get } from "raiton/framework"

// 1. Service — Singleton
@Injectable(LifetimeEnum.SINGLETON)
class UserRepository {
  private users = [{ id: 1, name: "Alice" }]

  findAll() { return this.users }
  findById(id: number) { return this.users.find(u => u.id === id) }
}

// 2. Contrôleur avec injection
@Controllable("/users")
export class UserController {
  constructor(
    @Inject() private repo: UserRepository
  ) {}

  @Get("/")
  list() {
    return this.repo.findAll()
  }

  @Get("/:id")
  get(@Param("id") id: string) {
    return this.repo.findById(Number(id))
  }
}
```

## Advanced internal methods

| Method | Usage |
|---------|-------|
| `updateConstruct(name, construct)` | Updates the constructor of an entry (HMR) |
| `getDependents(name)` | Lists the direct dependents of an entry |
| `registerArtifactPath(name, path)` | Registers an artifact path |
| `getArtifactPath(name)` | Retrieves an artifact path |

---

[← controller.md](controller.md) | [↑ core/](README.md) | [plugin-scope.md →](plugin-scope.md)
