# Protorians Raiton

[![Version](https://img.shields.io/npm/v/raiton.svg)](https://www.npmjs.com/package/raiton)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**Protorians Raiton** est un framework backend moderne et performant, 
conçu pour construire des microservices TypeScript. Optimisé pour **Bun**, 
il offre également un support complet pour **Node.js** et **Deno**.

## Caractéristiques

- **Optimisé pour Bun** : Utilise `Bun.serve` nativement pour des performances maximales.
- **Multi-Runtime** : Compatible avec Bun (recommandé), Node.js et les environnements Web.
- **Architecture Décorative** : Utilise les décorateurs TypeScript pour définir contrôleurs, routes et injections.
- **Modulaire** : système de plugins et de middlewares flexible, plugins décorés `@Plugin()` découverts via les artifacts `*.plugin.ts`.
- **CLI Puissant** : Création de projet, générateurs, inventaire, diagnostic, OpenAPI, client typé, contrats et commandes personnalisées versionnées dans `.raiton/cli/commands`.
- **Schema-first** : une seule définition TypeBox alimente validation runtime, types, OpenAPI et client.
- **ORM-ready** : ORM déclarable dans `raiton.config.ts` et générateurs de kits Prisma, Drizzle, TypeORM, Kysely et Sequelize, sans coupler le framework à un ORM.
- **AI-friendly** : manifeste versionné, `llms.txt`, `AGENTS.md`, MCP HTTP **et** stdio.
- **Observabilité opt-in** : corrélation, métriques Prometheus, traces OTLP, arrêt gracieux.
- **Event-driven opt-in** : contrats typés, `@EventSubscriber`/`@OnEvent`, transports mémoire, Redis Streams et RabbitMQ, retry/DLQ/idempotence/outbox.
- **Module kernel** : capabilities activables, adapters, dépendances, santé, `*.module.ts` et commandes `module`.
- **IA & agents** : contrats `AiProvider`, `*.agent.ts`, outils, mémoire, guardrails, usage et `AgentRuntime`.
- **Vault** : chiffrement d'enveloppe, champs `@Encrypted()`, rotation, signature et crypto-shredding.
- **Kits métier** : `defineKit`, ressources, conformité et scaffold `kit new`.

## Installation

```bash
bun add raiton reflect-metadata
# ou
npm install raiton reflect-metadata
```

> **Note :** Raiton nécessite `reflect-metadata` pour fonctionner avec les décorateurs. Importez-le au début de votre point d'entrée.

## Démarrage Rapide

### 1. Créez un contrôleur (`source/controllers/hello.controller.ts`)

```typescript
import { Controllable, Get, Param } from "raiton/framework";

@Controllable('/hello')
export class HelloController {
    @Get('/')
    index() {
        return { message: "Bonjour de Raiton !" };
    }

    @Get('/:name')
    greet(@Param("name") name?: string) {
        return { message: `Bonjour, ${name} !` };
    }
}
```

### 2. Configurez votre application (`source/main.ts`)

```typescript
import "reflect-metadata";
import { ThreadInterface } from "raiton/types";
import { Application } from "raiton/core";
import { RuntimeType } from "raiton/framework";

export default async (thread: ThreadInterface) => {
    const app = new Application({
        port: 5711,
        prefix: '/api'
    });

    return await thread.setup({
        application: app,
        runtime: RuntimeType.Bun
    }).run()
}
```

> **Note :** selon la configuration du projet, le bootstrapper est chargé depuis `source/main.ts` et la racine du projet peut être définie par `raiton.config.ts` via `rootDir`.

## Créer un projet

```bash
bun raiton new my-api --template api --runtime bun --yes
cd my-api
bun raiton dev
bun test
```

```bash
bun raiton generate resource users       # contrôleur + service + dépôt + DTO + test
bun raiton generate orm:prisma source/database  # kit Prisma (provider, dépôt, service)
bun raiton inspect --json                # inventaire machine-readable
bun raiton doctor                        # diagnostic actionnable
bun raiton update check --json           # release disponible sur le canal courant
bun raiton update                        # mise à jour + audit de compatibilité
bun raiton openapi export --out openapi.json
bun raiton client --out ./sdk
bun raiton mcp conformance --json
bun raiton module list --json
bun raiton agent list --json
bun raiton vault doctor --json
bun raiton kit new commerce --dry-run
```

## Contrats schema-first

```typescript
import { t } from "raiton/contracts"

export const CreateUser = t.object({
  email: t.string().email(),
  name: t.string().min(2),
})
export type CreateUser = t.infer<typeof CreateUser>
```

```typescript
@Post("/")
@Input(CreateUser)
@Output(User)
create(@Body() input: CreateUser) {
  return this.users.create(input)
}
```

Les charges invalides sont rejetées avant le handler avec un code stable
`VALIDATION_ERROR`, et le client généré compile sans `any`.

## Événements métier

```typescript
import {defineEvent, t} from "raiton/contracts"

export const UserCreated = defineEvent({
  name: "user.created",
  version: 1,
  payload: t.object({userId: t.string(), email: t.string().email()}),
})
```

```typescript
@EventSubscriber({name: "user-events", dlq: true})
export class UserEventsSubscriber {
  @OnEvent(UserCreated)
  async created(ctx: EventContextInterface<UserCreatedPayload>) {
    await this.notifications.welcome(ctx.payload.userId)
  }
}
```

```typescript
await this.events.publish(UserCreated, {userId, email})
```

Le transport mémoire suffit sans broker. Les transports durables, la DLQ, l'idempotence, l'outbox et les consumer groups sont documentés dans [docs/user-guide/events/README.md](docs/user-guide/events/README.md).

## Utilisation du CLI

Raiton est livré avec une interface en ligne de commande pour faciliter le développement.
Il fonctionne sur **Bun**, **Node.js** et **Deno**.

```bash
# Bun — exécution TypeScript native
bun raiton dev      # mode développement avec HMR
bun raiton build    # build du projet
bun raiton start    # démarrage en production (sans HMR)

# Node.js (bundle JS préalable : bun run build)
node build/bin/index.mjs dev
node build/bin/index.mjs start

# Deno
deno task dev       # mode développement avec HMR (--watch)
deno task build
deno task start     # démarrage en production
deno task compile   # binaire autonome stable et rapide
```

### Mises à jour et canaux de release

Les branches publient automatiquement leur release GitHub : `main` produit les
versions stables (`X.Y.Z`), `beta` et `alpha` produisent des pré-releases
(`X.Y.Z-beta.N`, `X.Y.Z-alpha.N`). Le CLI déduit le canal de la version
installée et rappelle discrètement les mises à jour disponibles.

```bash
bun raiton update check              # vérifier le canal courant
bun raiton update check --channel beta --json
bun raiton update --dry-run          # voir la release et la commande
bun raiton update                    # installer puis auditer la compatibilité
bun raiton update audit --json       # audit seul
```

Une mise à jour potentiellement cassante demande `--yes` (ou une confirmation
interactive). L'audit post-installation contrôle la version installée, les
`peerDependencies`, les `engines` et exécute le `doctor` du CLI mis à jour.
`RAITON_NO_UPDATE_CHECK=1` désactive le rappel passif pour un processus.

### Commandes personnalisées

Ajoutez vos propres commandes dans `.raiton/cli/commands/*.command.ts` :

```typescript
import {RaitonCommand} from "raiton/core"

export default class SeedCommand extends RaitonCommand {
  public readonly name = "seed"
  public readonly description = "Peuple la base de données"

  public register(): void {
    this.cli.command(this.name).action(() => console.log("Seeding..."))
  }
}
```

`bun raiton seed` exécute la commande. Le dossier `.raiton/cli` doit être
versionné ; le `.gitignore` généré ignore `.raiton/*` mais réintègre
`!.raiton/cli/`. Un squelette est disponible via
`bun raiton generate command seed`.

Les packages installés dans `node_modules` peuvent aussi fournir des commandes
et personnaliser le CLI. Ils doivent être listés dans `main.console.ts` :

```typescript
import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/admin-cli"],
})
```

Chaque package expose son entrée via `main.console.ts`, `package.json#raiton.cli`
ou `exports["./cli"]`.

## Déboguer avec un agent IA

Les surfaces de debug sont opt-in et désactivées par défaut en production.

```bash
bun raiton call GET /api/items/:id --param id=42 --json
bun raiton requests --since 5m
bun raiton explain --last --json
bun raiton verify --json
bun raiton mcp debug --stdio        # ou --http --port 5711
```

- résolution de route et validation locale avant envoi ;
- journal borné, expurgé et explications avec chronologie, source et actions ;
- serveur MCP de debug (`routes.list`, `routes.call`, `requests.explain`, `manifest.get`, …) ;
- erreurs enrichies avec attendu, reçu, emplacement et `hint` en développement.

Voir [docs/user-guide/debug.md](docs/user-guide/debug.md).

## Runtimes supportés

Raiton détecte automatiquement l'environnement d'exécution et adapte son serveur :

- **Bun** : Utilisation de `Bun.serve`.
- **Node.js** : Adaptateur pour serveurs HTTP Node.
- **Deno** : Utilisation de `Deno.serve`.

## Documentation API

Pour l’usage applicatif, voir le guide développeur : [docs/user-guide/README.md](docs/user-guide/README.md)

Example
```typescript
  import { Controllable, Get, ApiOkResponse, ApiResponse } from 'raiton/framework';

  @Controllable('/users')
  export class UserController {
      @Get()
      @ApiOkResponse({
          description: 'Returns a list of users',
          type: Array,
          isArray: true
      })
      async getUsers() {
          return [{ id: 1, name: 'John Doe' }, { id: 2, name: 'Jane Smith' }];
      }

      @Get('/:id')
      @ApiResponse({
          status: 200,
          description: 'Returns the user if found',
          type: Object
      })
      @ApiResponse({
          status: 404,
          description: 'User not found'
      })
      async getUserById() {
          // ... implementation
          return { id: 1, name: 'John Doe' };
      }
  }
```

```typescript
import { Controllable, Get, ApiQuery } from "raiton/framework";

  @Controllable("/users")
  export class UserController {
    @Get()
    @ApiQuery("name", { description: "Filter by name", required: false, type:
  String })
    @ApiQuery("limit", { description: "Max results", required: false, type:
  Number })
    async getUsers(ctx) {
      const { name, limit } = ctx.query;
      // …
    }
  }
```

## Licence

Ce projet est sous licence MIT. Voir le fichier [LICENSE](LICENSE) pour plus de détails.

---
Développé avec ❤️ par **Y. Yannick GOBOU**
