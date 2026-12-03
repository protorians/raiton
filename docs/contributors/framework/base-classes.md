# Base Classes

**Files:** `source/framework/`
**Import:** `import { DataTransferObject, ViewModel, DelegateController, DelegateService, DelegateRepository, ParameterBag, Artifacts } from "raiton/framework"`

> **Navigation:** [← env.md](env.md) | [↑ framework/](README.md) | [decorators/ →](decorators/README.md)

## `DataTransferObject` (DTO)

**File:** `source/framework/data-transfer-object.ts`

Base class for validating incoming data. Uses `class-validator`.

```typescript
import { DataTransferObject } from "raiton/framework"
import { IsString, IsEmail, IsNotEmpty, IsNumber, Min, Max } from "class-validator"

class CreateUserDto extends DataTransferObject {
  @IsString()
  @IsNotEmpty()
  name!: string

  @IsEmail()
  email!: string

  @IsNumber()
  @Min(18)
  age!: number
}

class UpdateUserDto extends DataTransferObject {
  @IsString()
  name?: string

  @IsEmail()
  email?: string
}
```

### Usage in a controller

```typescript
@Controllable("/users")
export class UserController {
  @Post("/")
  create(@Body() data: CreateUserDto) {
    // data est automatiquement validé avant l'exécution
    // Si invalide → erreur de validation
    return { success: true, data }
  }
}
```

## `ViewModel`

**File:** `source/framework/view-model.ts`

Base class for view models (response formatting).

```typescript
import { ViewModel } from "raiton/framework"

class UserViewModel extends ViewModel {
  constructor(private user: any) {
    super()
  }

  toJSON() {
    return {
      id: this.user.id,
      name: this.user.name,
      email: this.user.email,
      createdAt: this.user.created_at,
    }
  }
}

// Utilisation
@Controllable("/users")
export class UserController {
  @Get("/:id")
  get(@Param("id") id: string) {
    const user = { id: 1, name: "Alice", email: "alice@test.com", password: "secret" }
    return new UserViewModel(user)  // Le mot de passe est exclu
  }
}
```

## `DelegateController`

**File:** `source/framework/controllers.ts`

Empty base class for controllers. Currently has no added functionality.

```typescript
import { DelegateController } from "raiton/framework"

export class HealthController extends DelegateController {
  // Méthodes spécifiques
}
```

## `DelegateService`

**File:** `source/framework/services.ts`

Base class for domain services. Provides `this.repository` for data access.

```typescript
import { DelegateService, DelegateRepository, Injectable } from "raiton/framework"

class UserRepository extends DelegateRepository {
  findAll() { return [] }
  findById(id: number) { return { id } }
}

@Injectable(LifetimeEnum.SINGLETON)
class UserService extends DelegateService {
  constructor() {
    super()
    this.repository = UserRepository  // ou une instance
  }

  getUsers() {
    return this.repository.findAll()
  }
}
```

## `DelegateRepository`

**File:** `source/framework/repositories.ts`

Base class for repositories. Checks that the model is valid before operations.

```typescript
import { DelegateRepository } from "raiton/framework"

class UserRepository extends DelegateRepository {
  // this.model est disponible après initialisation
}
```

For an ORM, `raiton generate orm:<orm> <répertoire>` generates a provider, a
generic repository and a service that extend this foundation without modifying the framework.
See [../user-guide/orm.md](../../user-guide/orm.md).

## `ParameterBag`

**File:** `source/framework/parameter-bag.ts`

Typed container for dynamic parameters with safe access.

```typescript
import { ParameterBag } from "raiton/framework"

const bag = new ParameterBag()

// Définir des valeurs
bag.set("name", "Alice")
bag.set("count", 42)
bag.set("active", true)

// Lire des valeurs
bag.get("name")       // "Alice"
bag.get("missing")    // undefined
bag.get("count")      // 42

// Itérer
bag.forEach((key, value) => console.log(key, value))

// Vider
bag.clear()
```

## `Artifacts`

**File:** `source/framework/artifacts.ts`

Registry of artifact types with HMR support.

```typescript
import { Artifacts } from "raiton/framework"

// Types par défaut
Artifacts.defaultTypes  // [
//   "service",
//   "provider",
//   "type",
//   "interface",
//   "repository",
//   "database",
//   "db",
//   "util",
//   "utility",
//   "source",
//   "controller",
//   "socket",
//   "middleware",
//   "hook",
//   "plugin",
//   "event",
//   "listener",
//   "validator",
//   "strategy",
//   "strategy-provider",
//   "strategy-type",
//   "use-case",
//   "dto",
//   "entity",
//   "model",
//   "schema",
// ]

// Enregistrer des types supplémentaires
Artifacts.registerMany("command", "event")

// Vérifier si un fichier est un artifact
Artifacts.is("user.controller.ts")  // true
Artifacts.is("user.controller.js")  // true
Artifacts.is("user.service.ts")     // true
Artifacts.is("README.md")           // false

// Recharger un artifact (HMR)
Artifacts.reload(importedModule, filename)
```

### Related utility functions

```typescript
import {
  isControllerArtifact,
  isSocketArtifact,
  isServiceArtifact,
  isArtifact,
} from "raiton/framework"

isControllerArtifact("user.controller.ts")   // true
isControllerArtifact("user.controller.js")   // true
isSocketArtifact("chat.socket.ts")            // true
isServiceArtifact("auth.service.ts")          // true
isArtifact("user.controller.ts")              // true (n'importe quel type)
```

---

[← env.md](env.md) | [↑ framework/](README.md) | [decorators/ →](decorators/README.md)
