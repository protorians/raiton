# Configuration

**Files:** `source/core/config/`
**Import:** `import { RaitonConfig, defineConfig } from "raiton/core"`

> **Navigation:** [← plugin-scope.md](plugin-scope.md) | [↑ core/](README.md) | [builder-thread.md →](builder-thread.md)

## `RaitonConfig`

Loads the configuration from a `raiton.config.*` file located at the project root.

```typescript
class RaitonConfig {
  static current: Map<keyof ConfigurableInterface, any>
  static get<K>(key: K): ConfigurableInterface[K] | undefined
  static getOrm(): ResolvedOrmConfig
  static sync(workdir: string): Promise<Map<...>>
}
```

### `RaitonConfig.sync(workdir)`

Loads the configuration asynchronously. Called automatically by the bootstrapper.

**Load order:**

1. Looks for `raiton.config.json` in the working directory
2. If not found, looks for `raiton.config.js` then `raiton.config.mjs`
3. Merges with the default configuration

**Default configuration:**

```typescript
{
  rootDir: ".",
  version: "0.0.1"
}
```

### `RaitonConfig.get(key)`

```typescript
const rootDir = RaitonConfig.get("rootDir")  // "./" par défaut
const version = RaitonConfig.get("version")  // "0.0.1" par défaut
const port = RaitonConfig.get("port")        // Défini dans le fichier
```

### `RaitonConfig.getOrm()`

```typescript
const orm = RaitonConfig.getOrm()
// {type: "prisma", directory: "source/database", token: "prisma", connectionStringEnv: "DATABASE_URL"}
```

`orm` accepts a name (`"prisma"`, `"drizzle"`, `"typeorm"`, `"kysely"`,
`"sequelize"`) or an object `{type, directory, token, connectionStringEnv}`. Validation
rejects an unknown ORM, an object without `type`, and an absolute or out-of-project
directory.

### JSON file (`raiton.config.json`)

```json
{
  "rootDir": "./source",
  "version": "1.0.0",
  "port": 3000,
  "hostname": "0.0.0.0",
  "protocole": "http",
  "pathname": "/",
  "artifacts": {
    "types": ["controller", "socket", "service"]
  }
}
```

### JS file (`raiton.config.js`)

```javascript
export default {
  rootDir: "./source",
  version: "1.0.0",
  port: 3000,
  artifacts: {
    types: ["controller", "socket"],
  },
}
```

## `defineConfig`

Utility to build the configuration from `package.json`:

```typescript
import { defineConfig } from "raiton/core"

defineConfig({
  // Inspecte package.json pour extraire version, name, etc.
  rootDir: "./app",
})
```

## `ConfigurableInterface` interface

```typescript
interface ConfigurableInterface {
  rootDir?: string
  version?: string
  port?: number
  hostname?: string
  protocole?: string
  pathname?: string
  artifacts?: {
    types: string[]
  }
  orm?: "prisma" | "drizzle" | "typeorm" | "kysely" | "sequelize" | {
    type: "prisma" | "drizzle" | "typeorm" | "kysely" | "sequelize"
    directory?: string
    token?: string
    connectionStringEnv?: string
  }
}
```

## Typical usage

```bash
.
├── raiton.config.json   ← Configuration Raiton
├── package.json
└── source/              ← rootDir par défaut
```

```typescript
// Le bootstrapper appelle automatiquement :
await RaitonConfig.sync(process.cwd())

// Ensuite, l'application peut lire la config :
const rootDir = RaitonConfig.get("rootDir")  // "./source"
```

---

[← plugin-scope.md](plugin-scope.md) | [↑ core/](README.md) | [builder-thread.md →](builder-thread.md)
