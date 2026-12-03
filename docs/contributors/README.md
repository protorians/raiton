# Raiton — Contributor documentation

Documentation focused on contributing to the framework: internal architecture, core, runtime, decorators, plugins, CLI and types.

For application usage, see [../user-guide/README.md](../user-guide/README.md).

```
Version: 5.9.4-beta.15  |  Runtime: Bun (recommandé), Node.js, Deno  |  Licence: MIT
```

## Navigation

| Section | Description |
|---------|-------------|
| [core/](core/README.md) | Core: Application, Router, Middleware, DI, Plugins, Config |
| [framework/](framework/README.md) | Decorators, Runtime, Responses, Encryption, built-in plugins |
| [cli/](cli/README.md) | CLI, develop/build/start commands, HMR |
| [types/](types/README.md) | Type system and interfaces |

## Documentation structure

```
docs/
├── README.md                  ← Ce fichier
├── core/                      ← Module noyau
│   ├── README.md              ← Sommaire core/
│   ├── application.md         ← Classe Application
│   ├── router.md              ← Router, Route, RouteMatcher
│   ├── middleware.md          ← Pipeline middleware
│   ├── controller.md          ← ControllerBuilder, compilation
│   ├── injection.md           ← Injection de dépendances
│   ├── scheduler.md           ← SchedulerManager, cron, files d'attente
│   ├── plugin-scope.md        ← Système de plugins
│   ├── config.md              ← Configuration
│   └── builder-thread.md      ← Build, thread, cycle de vie
├── framework/                 ← Module framework
│   ├── README.md              ← Sommaire framework/
│   ├── runtime.md             ← Adaptateurs Bun/Node/Deno
│   ├── responses.md           ← Réponses et exceptions
│   ├── encryption.md          ← Hachage et chiffrement
│   ├── env.md                 ← Variables d'environnement
│   ├── base-classes.md        ← DTO, ViewModel, Service, Repository
│   ├── decorators/            ← Décorateurs
│   │   ├── README.md          ← Sommaire décorateurs
│   │   ├── controllable.md    ← @Controllable, @Get, @Post...
│   │   ├── parametrable.md    ← @Param, @Query, @Body...
│   │   ├── injection.md       ← @Injectable, @Inject
│   │   ├── middleware.md      ← @Middleware
│   │   ├── socket.md          ← @Socket, événements socket
│   │   └── openapi.md         ← Décorateurs OpenAPI
│   └── plugins/               ← Plugins intégrés
│       ├── README.md          ← Sommaire plugins
│       ├── body-parser.md     ← Body parser
│       ├── openapi.md         ← Plugin OpenAPI
│       └── security.md        ← CORS, headers, rate-limit...
├── cli/                       ← CLI
│   ├── README.md              ← Sommaire CLI
│   ├── commands.md            ← Commandes disponibles
│   └── hmr.md                 ← Hot Module Replacement
└── types/                     ← Types
    └── README.md              ← 29 fichiers de types
```

## Table of contents

- [Documentation structure](#documentation-structure)
- [Entry points (package.json exports)](#entry-points-packagejson-exports)
- [Commit conventions](#commit-conventions)

## Entry points (package.json exports)

| Import | Path |
|--------|--------|
| `raiton` or `raiton/core` | `source/core/index.ts` |
| `raiton/core/*` | `source/core/*.ts` |
| `raiton/framework` | `source/framework/index.ts` |
| `raiton/framework/*` | `source/framework/*.ts` |
| `raiton/types` | `source/types/index.ts` |
| `raiton/types/*` | `source/types/*.ts` |
| `raiton/commands/*` | `source/commands/*.ts` |

### Features
Always prioritize existing functionality over creating new features.

### Commit conventions
Commits must be logical commits separated by domain, feature or objective, in the order in which files were modified.
Use the following prefixes:

| Prefix           | Usage |
|------------------|-------|
| `feat`           | New feature |
| `fix`            | Bug fix |
| `breaking change`| Breaking change (backward-incompatible) |
| `release`        | Release preparation |
| `upgrade`        | Dependency update |
| `update`         | Update existing code (without adding features) |
| `add`            | Minor code addition (logs, helpers, config files) |
| `refactor`       | Refactoring without behavior change |
| `chore`          | Internal tasks (build, config, CI, workspace) |
| `docs`           | Documentation only |
| `remove`         | Remove code or files |
| `deprecate`      | Mark a feature as deprecated |

Run ```bun run version``` to update the application version automatically.

This script:
- detects the most relevant comparison base (latest release tag, otherwise upstream branch, otherwise full history);
- infers the increment type (major / minor / patch) from the commits since that base;
- updates `package.json`, **creates the git tag `v<version>`** and **syncs `CHANGELOG.md`** on every new version, so that versions published to npm are always traceable.

Use `--dry-run` to preview without changing anything, `--no-tag` to skip creating a tag, and `--base <ref>` to force the comparison base.
