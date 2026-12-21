# CLI and workflow

> **Navigation:** [← plugins](plugins.md) | [best-practices →](best-practices.md)

The CLI covers the standard development cycle of a Raiton application.

## Why use it

- start a server locally quickly
- verify behavior during implementation
- produce a compiled version for delivery or deployment

Raiton runs on the three major runtimes: **Bun**, **Node.js** and **Deno**.

```bash
# Bun — exécution TypeScript native (aucune compilation requise)
bun raiton dev
bun raiton build
bun raiton start

# Node.js — le CLI est fourni sous forme de bundle JS (build/bin/index.mjs)
node build/bin/index.mjs dev
node build/bin/index.mjs start

# Deno — exécution TypeScript native, tâches déclarées dans deno.json
deno task dev
deno task build
deno task start
deno task compile   # génère un binaire autonome (build/bin/raiton)
```

## Main commands

- `dev` starts the project with hot reloading (HMR)
- `build` generates an executable artifact
- `start` runs the application without HMR: native TypeScript on Bun/Deno, `.raiton/server/main.mjs` bundle on Node
- `start --develop` enables development behaviors; on Node, hot reload is not available (use `raiton dev`)

## Onboarding, contracts and diagnostics

```bash
bun raiton new my-api --template api --runtime bun --yes
bun raiton generate resource users
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database --dry-run
bun raiton routes --json
bun raiton inspect --json
bun raiton why GET /api/users/:id
bun raiton doctor --json
bun raiton update check --json
bun raiton update
bun raiton update audit --json
bun raiton openapi export --out openapi.json
bun raiton client --out ./sdk
bun raiton contract check --baseline openapi.baseline.json
bun raiton mcp list --json
bun raiton mcp conformance --json
bun raiton mcp serve math --http --port 5711
bun raiton call GET /api/items/:id --param id=42 --json
bun raiton requests --since 5m
bun raiton explain --last --json
bun raiton verify --json
bun raiton mcp debug --stdio
bun raiton auth strategies --json
bun raiton auth routes --json
bun raiton auth check --json
bun raiton graphql schema --json
bun raiton graphql operations --json
bun raiton graphql check --baseline .raiton/manifest.json --json
bun raiton queue list --json
bun raiton queue counts emails --json
bun raiton queue work --json
bun raiton cqrs list --json
bun raiton cqrs graph --json
bun raiton cqrs check --json
bun raiton docs agents
bun raiton build --json
bun raiton start --json
bun raiton dev --json
```

`dev`, `build` and `start` emit NDJSON events (`starting`,
`ready`, `built`, `spawned`) on `stdout` when `--json` is used.

Inventory, diagnostic and generation commands write a single JSON
document on `stdout` (logs on `stderr`) and use stable exit
codes: `0` success, `1` usage, `2` missing prerequisite, `3` file
conflict, `4` diagnostic.

`raiton docs agents` generates `AGENTS.md`, `CLAUDE.md`, `llms.txt` and `llms-full.txt`
at the project root, and the manifest, JSON schemas and CLI reference under
`docs/generated/`. Use `raiton docs agents --check` in CI to fail with exit code `4`
when generated files are stale.

## ORM generators

The CLI generates a persistence kit for common ORMs:

```bash
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database
bun raiton generate orm:typeorm source/database
bun raiton generate orm:kysely source/database
bun raiton generate orm:sequelize source/database
```

The target is a directory relative to the project. The generator produces a
provider, a generic repository, a service with `ping()` and transaction, then an
`index.ts`. It does not install the ORM dependencies and does not overwrite anything without
`--force`.

Details and examples: [orm.md](orm.md).

## Authentication, GraphQL, queues and CQRS

These four features are opt-in; their inventory and
diagnostic commands work like the others: `--json`, stable exit codes and
secrets never printed.

```bash
# Authentification Passport
bun raiton auth strategies --json
bun raiton auth routes --json
bun raiton auth check --json

# API GraphQL
bun raiton graphql schema --out schema.graphql --json
bun raiton graphql operations --json
bun raiton graphql check --baseline .raiton/manifest.json --json

# Files de jobs
bun raiton queue list --json
bun raiton queue inspect emails --status failed --json
bun raiton queue counts emails --json
bun raiton queue retry emails <id> --json
bun raiton queue remove emails <id> --yes --json
bun raiton queue pause emails --json
bun raiton queue resume emails --json
bun raiton queue drain emails --yes --json
bun raiton queue work --once --timeout 5000 --json

# CQRS
bun raiton cqrs list --json
bun raiton cqrs graph --json
bun raiton cqrs check --json
```

Destructive commands (`remove`, `drain`) require `--yes`. See the recipes
[authentication](recipes/authentication.md), [graphql](recipes/graphql.md),
[queues](recipes/queues.md) and [cqrs](recipes/cqrs.md).

## Bun 1.5 tooling and build flags

```bash
bun check --no-script
bun check --no-script -i
bun check --no-script --no-follow-imports
bun lint --no-script
bun lint --no-script --type-aware
bun fmt --no-script --check
bun test --isolate=modules
bun test tests --reporter=junit --reporter-outfile=junit.xml
bun raiton check --json
bun raiton build --check
bun raiton build --no-check
bun raiton build --backend bun
bun raiton build --compile --trim --outfile ./.raiton/bin/app
bun raiton build --compile --no-compile-runtime
bun raiton build --compile --explain=trim
bun raiton build --compile --disallow-code-generation-from-strings=strict
bun raiton build --archive zip
bun raiton build --dts --outdir build/types
bun raiton build --library --outdir dist
bun raiton start --check
```

`raiton check` exposes `--aot`, `--incremental`, `--no-follow-imports`,
`--explain` and `--json`. `raiton doctor --json` exposes `BUN_VERSION`,
`BUN_TOOLS`, `BUN_HTTP2`, `BUN_AOT`, `BUN_NATIVE_ADDON`, `BUN_TYPES_VERSION`
and `BUN_SECURITY_RECOMMENDATION`, plus the additive `runtime.capabilities`
block. `raiton inspect --json` adds `runtimeCapabilities`. A Bun < 1.5 version
produces a non-blocking warning; unsupported capabilities use stable error
codes and exit code `4`.

`docs agents` also writes the generated references `docs/generated/manifest.json`,
`config-schema.json`, `manifest-schema.json` and `cli/commands.md`. The
`--no-script` flags avoid recursion when a project declares `check`, `lint` or
`fmt` scripts with the same names. Bun 1.5 `bun test` options `--changed`,
`--staged`, `--reporter-junit-suites`, `--cpu-prof`, `--heap-prof` and
`--files-from` are documented in [bun-1.5.md](bun-1.5.md).

See [build.md](build.md) for AOT, archives and library builds.

## Useful commands

```bash
bun raiton --help
bun raiton --version
```

## Interactive mode

In a terminal (stdin and stdout attached to a TTY), the CLI completes
commands and prompts for missing information instead of failing:

- `raiton new` without a name suggests the name, the template (`api`, `minimal`,
  `mcp-agent`) and the runtime, then asks whether dependencies should be
  installed.
- `raiton generate` without a type suggests the list of artifacts and
  ORM integrations, then asks for the name or target directory.
- `raiton call`, `raiton why` and `raiton explain` suggest routes and
  captured requests, and prompt for missing path parameters.
- `raiton queue <action>` suggests the queue when its name is omitted.
- `raiton mcp inspect|test|serve|conformance` suggest the server, tool,
  transport and required JSON arguments.
- Destructive actions (`queue remove`, `queue drain`, `events dlq purge`,
  `mcp test` of a destructive tool) require explicit confirmation.
- Exports (`inspect --out`, `openapi export --out`, `contract snapshot`,
  `graphql schema --out`, generators, client, AsyncAPI) ask for confirmation
  before overwriting an existing file.

Long-running operations display a spinner on `stderr` (project inspection,
network calls, generation, diagnostics, MCP verification, etc.). `raiton verify`
displays a progress bar route by route.

Automation remains deterministic: `--json`, `--yes`, `RAITON_NO_INTERACTIVE=1`
or `CI=true` disable all prompts. `RAITON_NO_SPINNER=1` disables
animations. `--force` still allows overwriting without confirmation;
use `--dry-run` to inspect the plan before writing.

## Release channels and updates

Each branch publishes a distinct channel on GitHub Releases:

| Branch | Channel | Published version | GitHub Release |
| --- | --- | --- | --- |
| `main` | stable | `X.Y.Z` | Stable release |
| `beta` | beta | `X.Y.Z-beta.N` | Pre-release |
| `alpha` | alpha | `X.Y.Z-alpha.N` | Pre-release |

The publishing workflow automatically creates the GitHub release after the
branch is pushed. Release notes use the current section of
`CHANGELOG.md`.

The CLI passively checks the channel of the installed version. When a newer
release exists, a reminder is displayed on `stderr` (never on `stdout`,
so `--json` remains usable) and the full check runs in the
background with a local cache of 6 hours.

```bash
# Vérifier le canal courant (alpha, beta ou stable)
bun raiton update check

# Vérifier un canal précis sans installer
bun raiton update check --channel beta --json

# Installer la dernière release du canal courant puis auditer le projet
bun raiton update

# Installer une version précise (les pré-releases sont acceptées)
bun raiton update --release 6.17.0-beta.36

# Voir le plan sans modifier le projet
bun raiton update --dry-run

# Auditer la compatibilité sans mise à jour
bun raiton update audit --json
```

Main options:

- `--channel alpha|beta|main` forces the channel (by default, it is inferred from
  the suffix of the installed version).
- `--release <version>` targets a specific release.
- `--manager bun|npm|pnpm|yarn|deno` forces the package manager.
- `--dry-run` shows the release and the install command without running them.
- `--yes` accepts a potentially breaking change without confirmation.
- `--no-audit` skips the compatibility audit after installation.
- `--json` emits a single document on `stdout`.

After installation, the audit checks the version actually installed,
`peerDependencies`, the runtime `engines`, then runs the `doctor` of the
freshly installed CLI. Compatibility errors use exit code
`4`. To disable the passive reminder or the network check:

```bash
RAITON_NO_UPDATE_CHECK=1 bun raiton dev
```

The cache is located at `~/.cache/raiton/update-check.json` (or
`$XDG_CACHE_HOME/raiton/update-check.json`). `RAITON_UPDATE_CACHE_FILE` and
`RAITON_UPDATE_API_URL` let you relocate it or point to a
GitHub API mirror.

## Custom commands

You can extend the CLI with your own commands, without leaving your
project. Create a `.raiton/cli/commands/<name>.command.ts` file exporting by
default a class that extends `RaitonCommand`:

```ts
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

The command is then available like built-in commands:

```bash
bun raiton seed
```

A skeleton can be generated with `bun raiton generate command seed`.

The `.raiton/cli` folder and its contents **must be versioned**. The
`.gitignore` generated for new projects ignores only the rest of
`.raiton`:

```gitignore
node_modules
.raiton/*
!.raiton/cli/
build
.env
```

If your `.gitignore` still contains the `.raiton` line, replace it with these
two lines so that your commands are committed. `raiton doctor` reports
this case and `raiton doctor --fix` fixes the file automatically.

### Package-provided extensions

A project can also load the commands and customizations exposed by
packages installed in `node_modules`. The list is explicit: only the
packages declared in `main.console.ts` are loaded.

```ts
// main.console.ts
import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/admin-cli", "@acme/billing-cli"],
})
```

Accepted forms for `packages`:

```ts
export default defineCli({
  packages: {
    "@acme/admin-cli": {entry: "./cli/admin.ts"},
    "@acme/billing-cli": true,
  },
})
```

Each package must expose a CLI entry. Raiton resolves, in this order:

1. the explicit entry provided in `main.console.ts`;
2. `package.json#raiton.cli`;
3. the `"./cli"` export of `package.json`;
4. `main.console.ts` at the package root.

The package entry exports its commands and can customize the CLI:

```ts
// node_modules/@acme/admin-cli/main.console.ts
import {defineCli, RaitonCommand} from "raiton/core"

export default defineCli({
  commands: [AdminCommand],
  setup({cli, workdir}) {
    cli.command("admin:doctor").action(() => {
      console.log(`Admin CLI ready in ${workdir}`)
    })
  },
})
```

`commands` accepts `RaitonCommand` classes or
`{name, description, run}` definitions. `setup(context)` and `register(cli, context)`
allow adding global options, commands or hooks. The context
contains `cli`, `workdir`, `appdir` and the package name.

When evolving the application, keep the following order:
- modify the code
- run `bun raiton dev`
- check the behavior
- run `bun raiton build` before delivery

## Dev mode vs prod mode

Dev mode uses the built-in HMR system: the builder watches the
source directory and recompiles artifacts (controllers, services,
middlewares, sockets, hooks, MCP) without restarting the process.

`start` mode starts the application without HMR:
- on **Bun** and **Deno**, the TypeScript bootstrapper is imported directly
- on **Node.js**, the application is compiled (esbuild) to `.raiton/server/main.mjs`
  then executed. Each conventional artifact is also compiled into
  `.raiton/server` (for example `controllers/users.controller.mjs`) so that the
  production scan can discover it.
- if the build already exists, `start` reuses it; if it is missing (or an artifact
  has not yet been compiled), it compiles on the fly
- if the sources are newer than the build, `start` warns: run
  `raiton build` before `raiton start` to avoid serving an outdated version
- `start` does not automatically rebuild an existing outdated build: it
  warns then runs the build as is

## Runtimes

| Runtime | Native TS execution | Dev (HMR) | Prod (bundle) |
| --- | --- | --- | --- |
| Bun | Yes | `bun raiton dev` | `bun raiton start` |
| Node.js | No (JS bundle required) | `node build/bin/index.mjs dev` | `node build/bin/index.mjs start` |
| Deno | Yes | `deno task dev` | `deno task start` / `deno task compile` |

## Advantages

- simple and predictable flow
- suited to daily development
- keeps a clear distinction between local execution and compiled artifact

## Drawbacks

- requires carefully distinguishing `dev` and `start`
- the build adds an extra step before delivery

---

[← plugins](plugins.md) | [best-practices →](best-practices.md)
