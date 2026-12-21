# CLI commands

**Files:** `source/commands/`
**Built-in commands:** 19 commands

All diagnostic, inventory and generation commands support `--json`, a
non-interactive mode and stable exit codes
(`0` success, `1` usage, `2` missing prerequisite, `3` file conflict,
`4` diagnostic failure). Errors expose
`{ code, message, hint, docsUrl, location? }`.

`--dry-run` creates or modifies no files: it prints the plan and
reports files that would be overwritten; `--force` is still required for a
real write.

> **Navigation:** [← cli/](README.md) | [↑ cli/](README.md) | [hmr.md →](hmr.md)

## `develop` / `dev`

Development mode with Hot Module Replacement.

```bash
bun raiton develop
bun raiton dev  # alias
bun raiton dev --json  # événements NDJSON : spawned, starting, ready
```

**Execution flow:**

```typescript
// Ce qu'il se passe :
const builder = new RaitonBuilder(process.cwd(), {
  serve: true,   // Démarre le serveur HTTP
  hmr: true,     // Active le hot reload
})

await builder.prepare()
// → Résout les chemins (source, out, bootstrapper)
// → Active le watcher HMR

await builder.boot()
// → Importe le bootstrapper (main.ts)
// → Crée RaitonThread
// → thread.setup({application})
// → thread.run()
//   → ControllerBuilder.scan()
//   → HTTP Server listen()
//   → Watcher HMR actif
```

**Features:**
- Watcher on the source folder (recursive)
- Hot recompilation of modified controllers
- Artifact reloading
- Real-time request logs

```bash
# Exemple de sortie
[HMR] activated
[INFO] Local access: http://localhost:3000/
[INFO] LAN access: http://192.168.1.42:3000/
```

## `build` / `b`

Compiles the TypeScript application.

```bash
bun raiton build
bun raiton b      # alias
bun raiton build --develop   # Mode dev avec debug
bun raiton build --bootstrap # Boot sans compilation (diagnostic du bootstrapper)
bun raiton build --json      # Événements NDJSON : starting, built
```

`--develop` serves the application (like `dev`) and emits `ready` instead of `built`.

**Execution flow:**

```typescript
const builder = new RaitonBuilder(process.cwd(), {
  serve: false,
  hmr: false,
})

await builder.boot()
// → Importe le bootstrapper
// → Initialise les contrôleurs
// → builder.build(thread)
//   → execSync(`npx tsc -p tsconfig.json --outDir ${out} --noEmit`)
```

**Result:**
- Compilation into `.raiton/server/` (configurable)
- Uses the project's `tsconfig.json`
- Generates `.js` and `.d.ts` files

## `start` / `run`

Starts the application in production, without HMR.

```bash
bun raiton start
bun raiton run   # alias
bun raiton start --develop  # Mode développement (sans hot reload sur Node)
bun raiton start --json     # Événements NDJSON : starting, ready
```

In `--json` mode, `stdout` contains only NDJSON events; framework and child
process logs go to `stderr`.

**Execution flow:**

```ts
const builder = new RaitonBuilder(workdir, {serve: true, hmr: options.develop})
await builder.prepare()
await builder.boot()
```

**Features:**
- No HMR (except with `--develop`)
- `prepare()` installs no watcher when `hmr` is false
- On **Bun/Deno**: direct import of the TypeScript bootstrapper `source/main.ts`
- On **Node.js**:
  - reuses `.raiton/server/main.mjs` if it exists
  - compiles on the fly if the bundle, bridge or a conventional artifact is missing
  - each conventional artifact is compiled into `.raiton/server` so it can be
    discovered by the production scan
  - warns if sources are newer than the build; run
    `raiton build` before `raiton start`
- Loads the bridge artifact automatically
- Starts the scheduler after the server starts listening and marks the application ready
- `node .raiton/server/main.mjs` **does not start** the application: that file
  exports a `default(thread)` function. Use `node build/bin/index.mjs start`
  or `raiton start`.

## `artifact` / `art`

Inventory of detected artifacts.

```bash
bun raiton artifact --dump
bun raiton artifact --dump --json
```

## Onboarding, contracts and inventory

| Command | Role |
|---|---|
| `new <name>` | Creates a project (`api`, `minimal`, `mcp-agent`). In a terminal, prompts for the template and runtime; `--yes` forces default values; `--dry-run`, `--force`, `--offline`, `--no-install`. |
| `generate <type> <name>` | Generates `controller`, `service`, `repository`, `dto`, `mcp-tool`, `event`, `subscriber`, `plugin`, `test` or `resource` in the configured `rootDir`. |
| `generate orm:<orm> <directory>` | Generates an integration kit (`provider`, generic repository, service, `index.ts`) for `prisma`, `drizzle`, `typeorm`, `kysely` or `sequelize` in a relative directory. |
| `routes [--json]` | Lists mounted routes. |
| `inspect [--json]` | Emits the versioned manifest (routes, DI, config, env, MCP, sources). |
| `why <method> <path>` | Shows the file, line, decorator and artifact for a route. |
| `doctor [--json] [--fix]` | Actionable diagnostics (runtime, config, decorators, versions, ports, env). |
| `update [--channel] [--release] [--dry-run]` | Checks GitHub Releases, installs the channel version (`alpha`, `beta`, stable) then audits compatibility. |
| `update check [--channel] [--json]` | Checks releases for the current channel without installing. |
| `update audit [--json]` | Runs the compatibility audit (installed version, peers, engines, `doctor`). |
| `openapi export --out` | Exports the OpenAPI document from routes and contracts. |
| `client --out` | Generates a typed TypeScript client without `any`. |
| `contract check --baseline` | Detects contract breaks (route + field). |
| `contract snapshot --out` | Writes a contract baseline. |
| `mcp list\|inspect\|test` | MCP tools for reading or one-off invocation. |
| `mcp serve [--stdio\|--http]` | Serves an MCP server over stdio (default) or streamable HTTP. |
| `mcp conformance` | HTTP + stdio conformance suite. |
| `docs agents [--check]` | Generates root `AGENTS.md`, `CLAUDE.md`, `llms.txt` and `llms-full.txt`, plus schemas and references under `docs/generated/`. |

> `grafts` has been removed while no stable implementation is available.

## Updates and releases

The `.github/workflows/publish.yml` workflow creates a GitHub release after each
push to `main`, `beta` or `alpha`: stable release on `main`, pre-release on
`beta` and `alpha`. The CLI infers the channel from the installed version
suffix (`-alpha.N`, `-beta.N`, otherwise stable) and compares that version
against GitHub releases.

```bash
bun raiton update check                 # dernier release du canal courant
bun raiton update check --channel main  # forcer le canal stable
bun raiton update --dry-run             # plan d'installation
bun raiton update                       # install + audit
bun raiton update audit --json          # audit seul
```

A local cache (`~/.cache/raiton/update-check.json`) feeds the passive reminder
displayed on `stderr`. `RAITON_NO_UPDATE_CHECK=1` disables it. After
installation, the audit runs the `doctor` of the freshly installed CLI and
returns exit code `4` on a compatibility error.

## Project custom commands

You can add your own commands by creating `*.command.ts` files in your
project's `.raiton/cli/commands/` folder. This folder and its contents **must be
versioned**: unlike the rest of `.raiton` (build output), they are part of the
application code.

```ts
// .raiton/cli/commands/seed.command.ts
import {RaitonCommand} from "raiton/core"

export default class SeedCommand extends RaitonCommand {
  public readonly name = "seed"
  public readonly description = "Peuple la base de données"

  public register(): void {
    this.cli
      .command(this.name)
      .description(this.description)
      .action(() => this.run())
  }

  private async run(): Promise<void> {
    console.log("Seeding...")
  }
}
```

`RaitonCommands.harvest()` registers the framework commands then the project
commands. You can also generate a skeleton with
`raiton generate command seed` (or `raiton g command seed`).

The generated `.gitignore` ignores `.raiton/*` but explicitly re-includes
`.raiton/cli/`:

```gitignore
node_modules
.raiton/*
!.raiton/cli/
build
.env
```

> If your project was created with an older version, replace the
> `.raiton` line with the two lines above, otherwise your commands will not be
> committed. `raiton doctor` reports this case and `raiton doctor --fix` fixes it.

The legacy object format is still accepted for commands without class logic:

```ts
export default {
  name: "seed",
  description: "Peuple la base de données",
  run: async () => {
    console.log("Seeding...")
  },
}
```

## CLI extensions provided by packages

The `main.console.ts` file at the project root lists the packages installed in
`node_modules` that are allowed to extend the CLI:

```ts
// main.console.ts
import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/admin-cli"],
})
```

Supported forms: an array of names, an array of `{name, entry}`, or an object
`{[nom]: true | "./entrée.ts" | {entry: "./entrée.ts"}}`. Discovery is
intentionally limited to the listed packages.

Package entry resolution, in order:

1. explicit `entry` from the manifest;
2. `package.json#raiton.cli`;
3. `package.json#exports["./cli"]`;
4. `main.console.ts`, `main.console.mts`, `main.console.js`, etc. at the package root.

The entry can export:

- an array of commands;
- a `defineCli({commands, setup, register})` object;
- a `RaitonCommand` class;
- a `(cli, context) => void` function to customize the CLI globally.

```ts
// node_modules/@acme/admin-cli/main.console.ts
import {defineCli, RaitonCommand} from "raiton/core"

export default defineCli({
  commands: [AdminCommand],
  setup({cli}) {
    cli.command("admin:info").action(() => console.log("admin ready"))
  },
})
```

The context passed to `setup`/`register` contains `{cli, workdir, appdir,
package}`. Under Node.js, TypeScript entries are compiled on the fly with
esbuild, like the commands in `.raiton/cli/commands`.

## npm scripts

```json
{
  "scripts": {
    "dev": "bun run --hot source/bin/index.ts",
    "start": "bun run build/bin/index.mjs",
    "build": "bun build source/bin/index.ts --target=node --format=esm --outfile=build/bin/index.mjs"
  }
}
```

```bash
# Équivalents via npm scripts
npm run dev        # → bun raiton dev
npm run build      # → build via bun bundle
npm run start      # → bun raiton start
```

---

[← cli/](README.md) | [↑ cli/](README.md) | [hmr.md →](hmr.md)
