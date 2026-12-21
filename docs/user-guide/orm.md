# ORM and persistence layer

> **Navigation:** [← injection](injection.md) | [cli →](cli.md)

Raiton does not ship a built-in ORM: the framework remains agnostic and delegates
persistence to the tool chosen by the application. To avoid rewriting the
same wiring, the CLI generates a ready-to-adapt **integration kit**.

## Declare the project's ORM

The `raiton.config.ts` file can carry the persistence choice so that the
CLI, the manifest and the project's tools share the same value:

```typescript
export default {
  rootDir: "./source",
  orm: "prisma",
}
```

The detailed form also documents the directory and the connection wiring:

```typescript
export default {
  rootDir: "./source",
  orm: {
    type: "prisma",
    directory: "source/database",
    token: "prisma",
    connectionStringEnv: "DATABASE_URL",
  },
}
```

`RaitonConfig.getOrm()` returns the resolved configuration (`type`, `directory`,
`token`, `connectionStringEnv`) with the default values. The framework does not
load the ORM for you: generation remains explicit with
`raiton generate orm:<orm> <répertoire>`.

## Generate an ORM kit

```bash
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database
bun raiton generate orm:typeorm source/database
bun raiton generate orm:kysely source/database
bun raiton generate orm:sequelize source/database
```

The second argument is a **relative directory path** from the project. It cannot
be absolute, go up with `..` or leave the project root.

Common options:

| Option | Effect |
|---|---|
| `--dry-run` | Prints the file plan without writing anything |
| `--force` | Allows explicit overwriting of existing files |
| `--json` | Emits a single JSON document on `stdout` |

```bash
bun raiton generate orm:prisma source/database --dry-run
bun raiton generate orm:prisma source/database --force
bun raiton generate orm:drizzle source/database --json
```

## Generated files

For `raiton generate orm:prisma source/database`:

```text
source/database/
├── prisma.provider.ts     # connexion enregistrée dans le conteneur
├── prisma.repository.ts   # dépôt générique à étendre par modèle
├── prisma.service.ts      # client, ping et helper de transaction
└── index.ts               # réexports
```

The `index.ts` file lets you import the whole kit:

```typescript
import {PrismaProvider, PrismaRepository, PrismaService} from "../database"
```

If `rootDir` is configured, a path starting with `source/` is moved under
the effective root, like the other Raiton generators.

## Supported ORMs

| Generator | Package to install | Generated connection |
|---|---|---|
| `orm:prisma` | `@prisma/client` | `PrismaClient` under the `prisma` token |
| `orm:drizzle` | `drizzle-orm`, `drizzle-kit` | Bun SQL driver under the `drizzle` token |
| `orm:typeorm` | `typeorm`, SQL driver | `DataSource` under the `typeorm` token |
| `orm:kysely` | `kysely`, `pg` | PostgreSQL `Kysely` under the `kysely` token |
| `orm:sequelize` | `sequelize`, SQL driver | `Sequelize` under the `sequelize` token |

The generated Drizzle provider targets Bun (`bun:sql`). For Node.js, replace the
driver with `drizzle-orm/node-postgres` or another driver while keeping the
`drizzle` token.

### Drizzle and Bun 1.5

The generated Drizzle Bun provider is compatible with Bun 1.5 and includes:

- explicit `DATABASE_URL` validation with a readable error when missing;
- a readable `Bun SQL client` configuration error and a `ping()` connection
  probe with a clear message on failure;
- singleton reuse across HMR reloads and `onUnmount()` closing the pool;
- optional `transform: SQL.camel` column mapping (commented example in the
  provider);
- documented Bun 1.5 SQL features: `COPY ... FROM STDIN` streams, JS arrays and
  `sql.json(value)`, `result.columns` metadata and cancelling long queries via
  `query.cancel()`.

The generated `DrizzleService` exposes the database, `ping()` and transaction
helper; other ORM templates are unchanged.

## Using the kit

Each kit exposes three building blocks:

1. **Provider**: singleton connection registered in the Raiton container.
2. **Repository**: generic abstract class (`DelegateRepository`) with
   `list`, `find`, `create`, `update`, `remove` and `count`.
3. **Service**: client access, `ping()` for the health check and transaction
   helper.

### Prisma

```typescript
import {Injectable} from "raiton/framework"
import type {User} from "@prisma/client"
import {PrismaProvider, PrismaRepository} from "../database"

@Injectable()
export class UsersRepository extends PrismaRepository<User> {
  protected readonly delegate = this.prisma.user

  constructor(private readonly prisma: PrismaProvider) {
    super()
  }
}
```

### Drizzle

```typescript
import {Injectable} from "raiton/framework"
import {users} from "../schema"
import {DrizzleProvider, DrizzleRepository} from "../database"

@Injectable()
export class UsersRepository extends DrizzleRepository<typeof users, User> {
  protected readonly database = this.drizzle.database
  protected readonly table = users

  constructor(private readonly drizzle: DrizzleProvider) {
    super()
  }
}
```

### TypeORM

```typescript
import {Injectable} from "raiton/framework"
import {User} from "../entities/user.entity"
import {TypeOrmProvider, TypeOrmRepository} from "../database"

@Injectable()
export class UsersRepository extends TypeOrmRepository<User> {
  protected readonly dataSource = this.provider.dataSource
  protected readonly entity = User

  constructor(private readonly provider: TypeOrmProvider) {
    super()
  }
}
```

### Kysely

```typescript
import {Injectable} from "raiton/framework"
import type {DatabaseSchema} from "../database"
import {KyselyProvider, KyselyRepository} from "../database"

@Injectable()
export class UsersRepository extends KyselyRepository<DatabaseSchema, "users"> {
  protected readonly database = this.provider.database
  protected readonly table = "users" as const

  constructor(private readonly provider: KyselyProvider) {
    super()
  }
}
```

### Sequelize

```typescript
import {Injectable} from "raiton/framework"
import {User} from "../models/user.model"
import {SequelizeRepository} from "../database"

@Injectable()
export class UsersRepository extends SequelizeRepository<User> {
  protected readonly entity = User
}
```

## Transactions and health check

The generated services expose a transaction and a connection test:

```typescript
import {Injectable, Inject} from "raiton/framework"
import {PrismaService} from "../database"

@Injectable()
export class UsersService {
  constructor(@Inject(PrismaService) private readonly database: PrismaService) {}

  createUser(data: {name: string}) {
    return this.database.transaction(async (tx) => {
      return tx.user.create({data})
    })
  }
}
```

```typescript
import {HealthCheckManager, Injection} from "raiton/framework"
import {PrismaService} from "./database"

const database = Injection.resolve(PrismaService)

HealthCheckManager.configure({
  checks: [
    {
      name: "database",
      check: async () => {
        await database.ping()
        return {status: "healthy" as const}
      },
    },
  ],
})
```

## What the generator does not do

- it creates neither models, entities nor migrations: these artifacts remain
  specific to the ORM;
- it does not generate a concrete repository per domain, only the base class to
  extend;
- it does not add an outbox adapter: `OutboxStoreInterface` remains
  generic and the SQL/ORM implementation must be written in the same transaction
  as the business data;
- it installs no dependency and does not modify `package.json`.

See also [events/reliability.md](events/reliability.md) for the outbox and
[health-check.md](health-check.md) for health checks.

---

[← injection](injection.md) | [cli →](cli.md)
