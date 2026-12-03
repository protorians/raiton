# CLI (Command-Line Interface)

**Files:** `source/bin/`, `source/commands/`
**CLI import:** `bun raiton <command>`

> **Navigation:** [← contributor docs](../README.md) | [↑ Index](../README.md) | [commands.md →](commands.md)

## Table of contents

| File | Description |
|---------|-------------|
| [commands.md](commands.md) | Details of the `new`, `generate`, `routes`, `inspect`, `why`, `doctor`, `openapi`, `client`, `contract`, `mcp`, `docs`, `develop`, `build`, `start`, `artifact` commands |
| [hmr.md](hmr.md) | How Hot Module Replacement works |

## Available commands

| Command | Alias | Description |
|----------|-------|-------------|
| `develop` | `dev` | Development mode with Hot Reload |
| `build` | `b` | TypeScript compilation to JavaScript |
| `start` | `run` | Production startup |
| `artifact` | `art` | Artifact management |
| `generate` | `g` | Artifact and ORM kit generation |
| `inspect` | - | Machine-readable inventory |
| `doctor` | - | Actionable diagnostics |
| `mcp` | - | MCP HTTP/stdio tools |
| `docs` | - | Documentation for agents |

```bash
# Aide
bun raiton --help

# Version
bun raiton --version
```

## CLI file structure

```
bin/
├── index.ts           ← Point d'entrée (shebang)
├── cli.ts             ← Définition Commander
├── bootstrapper.ts    ← Initialisation
├── cli-tools.ts       ← Utilitaires cross-runtime
└── constants.ts       ← Détection de runtime

commands/
├── start.command.ts      ← start/run
├── develop.command.ts    ← develop/dev
├── build.command.ts      ← build/b
├── artifact.command.ts   ← artifact/art
├── new.command.ts        ← création de projet
├── generate.command.ts   ← génération d'artifacts
├── routes.command.ts     ← liste des routes
├── inspect.command.ts    ← manifeste de projet
├── why.command.ts        ← origine d'une route
├── doctor.command.ts     ← diagnostic
├── openapi.command.ts    ← export OpenAPI
├── client.command.ts     ← client typé
├── contract.command.ts   ← contrôle de contrat
├── mcp.command.ts        ← outils MCP
└── docs.command.ts       ← documentation agents
```

## Startup flow

```typescript
// source/bin/index.ts
import "reflect-metadata"
import CLI from "./cli"
import { bootstrapper } from "./bootstrapper"

bootstrapper(CLI)
```

```typescript
// source/bin/bootstrapper.ts
bootstrapper(CLI) {
  1. Récupère le répertoire de travail (workdir + appdir)
  2. RaitonConfig.sync(workdir) → charge la configuration
  3. RaitonCommands.harvest() → commandes du framework, .raiton/cli/commands, puis packages de main.console.ts
  4. CLI.parse(process.argv) → exécute la commande
}
```

## Detailed documentation

| File | Description |
|---------|-------------|
| `commands.md` | Details of each command with examples |
| `hmr.md` | How Hot Module Replacement works |

---

[← docs/](../README.md) | [↑ Index](../README.md) | [commands.md →](commands.md)
