# ORM et couche de persistance

> **Navigation :** [← injection](injection.md) | [cli →](cli.md)

Raiton ne fournit pas d'ORM embarqué : le framework reste agnostique et délègue
la persistance à l'outil choisi par l'application. Pour éviter de réécrire le
même câblage, le CLI génère un **kit d'intégration** prêt à adapter.

## Déclarer l'ORM du projet

Le fichier `raiton.config.ts` peut porter le choix de persistance pour que le
CLI, le manifeste et les outils du projet partagent la même valeur :

```typescript
export default {
  rootDir: "./source",
  orm: "prisma",
}
```

La forme détaillée documente aussi le répertoire et le pilotage de la connexion :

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

`RaitonConfig.getOrm()` renvoie la configuration résolue (`type`, `directory`,
`token`, `connectionStringEnv`) avec les valeurs par défaut. Le framework ne
charge pas l'ORM à votre place : la génération reste explicite avec
`raiton generate orm:<orm> <répertoire>`.

## Générer un kit ORM

```bash
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database
bun raiton generate orm:typeorm source/database
bun raiton generate orm:kysely source/database
bun raiton generate orm:sequelize source/database
```

Le second argument est un **chemin de répertoire relatif** au projet. Il ne peut
pas être absolu, remonter avec `..` ni sortir de la racine du projet.

Options communes :

| Option | Effet |
|---|---|
| `--dry-run` | Affiche le plan de fichiers sans rien écrire |
| `--force` | Autorise l'écrasement explicite de fichiers existants |
| `--json` | Émet un document JSON unique sur `stdout` |

```bash
bun raiton generate orm:prisma source/database --dry-run
bun raiton generate orm:prisma source/database --force
bun raiton generate orm:drizzle source/database --json
```

## Fichiers générés

Pour `raiton generate orm:prisma source/database` :

```text
source/database/
├── prisma.provider.ts     # connexion enregistrée dans le conteneur
├── prisma.repository.ts   # dépôt générique à étendre par modèle
├── prisma.service.ts      # client, ping et helper de transaction
└── index.ts               # réexports
```

Le fichier `index.ts` permet d'importer l'ensemble du kit :

```typescript
import {PrismaProvider, PrismaRepository, PrismaService} from "../database"
```

Si `rootDir` est configuré, un chemin commençant par `source/` est déplacé sous
la racine effective, comme les autres générateurs Raiton.

## ORM supportés

| Générateur | Paquet à installer | Connexion générée |
|---|---|---|
| `orm:prisma` | `@prisma/client` | `PrismaClient` sous le token `prisma` |
| `orm:drizzle` | `drizzle-orm`, `drizzle-kit` | Driver Bun SQL sous le token `drizzle` |
| `orm:typeorm` | `typeorm`, driver SQL | `DataSource` sous le token `typeorm` |
| `orm:kysely` | `kysely`, `pg` | `Kysely` PostgreSQL sous le token `kysely` |
| `orm:sequelize` | `sequelize`, driver SQL | `Sequelize` sous le token `sequelize` |

Le provider Drizzle généré cible Bun (`bun:sql`). Pour Node.js, remplacez le
driver par `drizzle-orm/node-postgres` ou un autre driver en conservant le token
`drizzle`.

## Utiliser le kit

Chaque kit expose trois briques :

1. **Provider** : connexion singleton enregistrée dans le conteneur Raiton.
2. **Repository** : classe abstraite générique (`DelegateRepository`) avec
   `list`, `find`, `create`, `update`, `remove` et `count`.
3. **Service** : accès au client, `ping()` pour le health-check et helper de
   transaction.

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

## Transactions et health-check

Les services générés exposent une transaction et un test de connexion :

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

## Ce que le générateur ne fait pas

- il ne crée ni modèles, ni entités, ni migrations : ces artefacts restent
  propres à l'ORM ;
- il ne génère pas de dépôt concret par domaine, seulement la classe de base à
  étendre ;
- il n'ajoute pas d'adaptateur d'outbox : `OutboxStoreInterface` reste
  générique et l'implémentation SQL/ORM est à écrire dans la même transaction
  que la donnée métier ;
- il n'installe aucune dépendance et ne modifie pas `package.json`.

Voir aussi [events/reliability.md](events/reliability.md) pour l'outbox et
[health-check.md](health-check.md) pour les vérifications de santé.

---

[← injection](injection.md) | [cli →](cli.md)
