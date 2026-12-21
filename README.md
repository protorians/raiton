# Protorians Raiton

[![Version](https://img.shields.io/npm/v/raiton.svg)](https://www.npmjs.com/package/raiton)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Documentation](https://img.shields.io/badge/docs-online-blue.svg)](https://protorians.github.io/raiton.docs)

**Protorians Raiton** is a modern, high-performance backend framework
designed to build TypeScript microservices. Optimized for **Bun**,
it also provides complete support for **Node.js** and **Deno**.

## Features

- **Bun-optimized**: Uses `Bun.serve` natively for maximum performance.
- **Multi-runtime**: Compatible with Bun (recommended), Node.js and web environments.
- **Decorator architecture**: Uses TypeScript decorators to define controllers, routes, injections and API versions (`@Version`, `@VersionRedirect`, neutral paths and controller-level versions).
- **Modular**: flexible plugin and middleware system, `@Plugin()` decorated plugins discovered through `*.plugin.ts` artifacts.
- **Powerful CLI**: Project creation, generators, inventory, diagnostics, OpenAPI, typed client, contracts and custom commands versioned in `.raiton/cli/commands`.
- **Schema-first**: a single TypeBox definition feeds runtime validation, types, OpenAPI and the client.
- **ORM-ready**: ORM declarable in `raiton.config.ts` and kit generators for Prisma, Drizzle, TypeORM, Kysely and Sequelize, without coupling the framework to an ORM.
- **AI-friendly**: versioned manifest, root `llms.txt`, `llms-full.txt`, `AGENTS.md`, `CLAUDE.md`, MCP over HTTP **and** stdio.
- **Opt-in observability**: correlation, Prometheus metrics, OTLP traces, graceful shutdown.
- **Opt-in event-driven**: typed contracts, `@EventSubscriber`/`@OnEvent`, in-memory, Redis Streams and RabbitMQ transports, retry/DLQ/idempotency/outbox.
- **Bun 1.5 ready**: integrated `bun check`/`lint`/`fmt`/`test` tooling, AOT executables, HTTP/2, compression, WebSocket backpressure, `Bun.FetchSession`, `Bun.Archive`, `Bun.diff` and `Promise.allKeyed` with portable fallbacks.
- **Bolt kernel**: enableable capabilities, adapters, dependencies, health, `*.module.ts` and `module` commands.
- **AI & agents**: `AiProvider` contracts, `*.agent.ts`, tools, memory, guardrails, usage and `AgentRuntime`.
- **Vault**: envelope encryption, `@Encrypted()` fields, rotation, signing and crypto-shredding.
- **Post-quantum (opt-in)**: hybrid X25519 + ML-KEM-768 envelopes, ML-DSA/SLH-DSA signatures, PQC key lifecycle and AES-GCM migration.
- **Domain kits**: `defineKit`, resources, compliance and `kit new` scaffold.

## Branding

Raiton uses a small public vocabulary:

| Term     | Meaning                                        |
| -------- | ---------------------------------------------- |
| **Bolt** | A horizontal, reusable Raiton module.          |
| **Kit**  | A vertical, domain-specific assembly of Bolts. |

The code keeps the `module` terminology for compatibility: `defineModule`,
`@Module`, `*.module.ts`, `ModuleManager`, `MODULE_*` and `raiton module`.
In product documentation, these units are called **Bolts**. See the
[branding and nomenclature](https://protorians.github.io/raiton.docs/en/docs/6.x/branding/) page.

## Documentation

The complete official documentation is published at **[protorians.github.io/raiton.docs](https://protorians.github.io/raiton.docs)**.
Each feature has a guided walkthrough, a complete example and the CLI commands that verify it.

| I want to…                           | Official guide                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Start a project                      | [Quick start](https://protorians.github.io/raiton.docs/en/docs/6.x/quickstart/)                |
| Structure my application             | [Application and lifecycle](https://protorians.github.io/raiton.docs/en/docs/6.x/application/) |
| Validate inputs and generate OpenAPI | [Contracts](https://protorians.github.io/raiton.docs/en/docs/6.x/contracts/)                   |
| Browse decorators and APIs           | [Decorator reference](https://protorians.github.io/raiton.docs/en/docs/6.x/decorators/)        |
| Expose MCP tools                     | [MCP](https://protorians.github.io/raiton.docs/en/docs/6.x/mcp/)                               |
| Publish and consume events           | [Events](https://protorians.github.io/raiton.docs/en/docs/6.x/events/)                         |
| Protect routes                       | [Authentication](https://protorians.github.io/raiton.docs/en/docs/6.x/authentication/)         |
| Add a GraphQL API                    | [GraphQL](https://protorians.github.io/raiton.docs/en/docs/6.x/graphql/)                       |
| Process background jobs              | [Queues](https://protorians.github.io/raiton.docs/en/docs/6.x/queues/)                         |
| Separate commands and queries        | [CQRS](https://protorians.github.io/raiton.docs/en/docs/6.x/cqrs/)                             |
| Enable capabilities                  | [Bolts (modules)](https://protorians.github.io/raiton.docs/en/docs/6.x/modules/)               |
| Decouple infrastructure              | [Application ports](https://protorians.github.io/raiton.docs/en/docs/6.x/ports/)               |
| Build AI agents                      | [Agents and AI](https://protorians.github.io/raiton.docs/en/docs/6.x/agents/)                  |
| Encrypt sensitive data               | [Cryptographic vault](https://protorians.github.io/raiton.docs/en/docs/6.x/vault/)             |
| Prepare for post-quantum             | [PQC module](https://protorians.github.io/raiton.docs/en/docs/6.x/pqc/)                        |
| Package a business domain            | [Domain kits](https://protorians.github.io/raiton.docs/en/docs/6.x/kits/)                      |
| Observe lifecycle events             | [Hooks](https://protorians.github.io/raiton.docs/en/docs/6.x/hooks/)                           |
| Monitor production                   | [Observability](https://protorians.github.io/raiton.docs/en/docs/6.x/observability/)           |
| Generate database wiring             | [ORM kits](https://protorians.github.io/raiton.docs/en/docs/6.x/orm/)                          |
| Automate with the CLI                | [CLI reference](https://protorians.github.io/raiton.docs/en/docs/6.x/cli/)                     |

The offline reference lives in [`docs/`](docs/README.md). `raiton docs agents` writes
`AGENTS.md`, `CLAUDE.md`, `llms.txt` and `llms-full.txt` at the project root, plus schemas
and references under `docs/generated/`.

## Installation

```bash
bun add raiton reflect-metadata
# or
npm install raiton reflect-metadata
```

> **Note:** Raiton requires `reflect-metadata` to work with decorators. Import it at the beginning of your entry point.

## Quick Start

### 1. Create a controller (`source/controllers/hello.controller.ts`)

```typescript
import { Controllable, Get, Param } from "raiton/framework";

@Controllable("/hello")
export class HelloController {
    @Get("/")
    index() {
        return { message: "Hello from Raiton!" };
    }

    @Get("/:name")
    greet(@Param("name") name?: string) {
        return { message: `Hello, ${name}!` };
    }
}
```

### 2. Configure your application (`source/main.ts`)

```typescript
import "reflect-metadata";
import { ThreadInterface } from "raiton/types";
import { Application } from "raiton/core";
import { RuntimeType } from "raiton/framework";

export default async (thread: ThreadInterface) => {
    const app = new Application({
        port: 5711,
        prefix: "/api",
    });

    return await thread
        .setup({
            application: app,
            runtime: RuntimeType.Bun,
        })
        .run();
};
```

> **Note:** depending on the project configuration, the bootstrapper is loaded from `source/main.ts` and the project root can be defined in `raiton.config.ts` via `rootDir`.

## Create a project

```bash
bun raiton new my-api --template api --runtime bun --yes
cd my-api
bun raiton dev
bun test
```

```bash
bun raiton generate resource users       # controller + service + repository + DTO + test
bun raiton generate orm:prisma source/database  # Prisma kit (provider, repository, service)
bun raiton inspect --json                # machine-readable inventory
bun raiton doctor                        # actionable diagnostics
bun raiton update check --json           # available release on the current channel
bun raiton update                        # update + compatibility audit
bun raiton openapi export --out openapi.json
bun raiton client --out ./sdk
bun raiton mcp conformance --json
bun raiton module list --json      # lists Bolts (modules)
bun raiton agent list --json
bun raiton vault doctor --json
bun raiton pqc doctor --json
bun raiton pqc algorithms --json
bun raiton kit new commerce --dry-run
```

## Schema-first contracts

```typescript
import { t } from "raiton/contracts";

export const CreateUser = t.object({
    email: t.string().email(),
    name: t.string().min(2),
});
export type CreateUser = t.infer<typeof CreateUser>;
```

```typescript
@Post("/")
@Input(CreateUser)
@Output(User)
create(@Body() input: CreateUser) {
  return this.users.create(input)
}
```

Invalid payloads are rejected before the handler with a stable
`VALIDATION_ERROR` code, and the generated client compiles without `any`.

## Domain events

```typescript
import { defineEvent, t } from "raiton/contracts";

export const UserCreated = defineEvent({
    name: "user.created",
    version: 1,
    payload: t.object({ userId: t.string(), email: t.string().email() }),
});
```

```typescript
@EventSubscriber({ name: "user-events", dlq: true })
export class UserEventsSubscriber {
    @OnEvent(UserCreated)
    async created(ctx: EventContextInterface<UserCreatedPayload>) {
        await this.notifications.welcome(ctx.payload.userId);
    }
}
```

```typescript
await this.events.publish(UserCreated, { userId, email });
```

The in-memory transport is sufficient without a broker. Durable transports, the DLQ, idempotency, the outbox and consumer groups are documented in [docs/user-guide/events/README.md](docs/user-guide/events/README.md).

## CLI usage

Raiton ships with a command-line interface to ease development.
It runs on **Bun**, **Node.js** and **Deno**.

```bash
# Bun — native TypeScript execution
bun raiton dev      # development mode with HMR
bun raiton build    # build the project
bun raiton start    # production start (without HMR)

# Node.js (prebuilt JS bundle: bun run build)
node build/bin/index.mjs dev
node build/bin/index.mjs start

# Deno
deno task dev       # development mode with HMR (--watch)
deno task build
deno task start     # production start
deno task compile   # stable, fast standalone binary
```

### Updates and release channels

Branches automatically publish their GitHub release: `main` produces
stable versions (`X.Y.Z`), `beta` and `alpha` produce pre-releases
(`X.Y.Z-beta.N`, `X.Y.Z-alpha.N`). The CLI infers the channel from the
installed version and discreetly reminds you of available updates.

```bash
bun raiton update check              # check the current channel
bun raiton update check --channel beta --json
bun raiton update --dry-run          # show the release and the command
bun raiton update                    # install then audit compatibility
bun raiton update audit --json       # audit only
```

A potentially breaking update requires `--yes` (or an interactive
confirmation). The post-install audit checks the installed version,
`peerDependencies`, `engines` and runs the updated CLI `doctor`.
`RAITON_NO_UPDATE_CHECK=1` disables the passive reminder for one process.

### Custom commands

Add your own commands in `.raiton/cli/commands/*.command.ts`:

```typescript
import { RaitonCommand } from "raiton/core";

export default class SeedCommand extends RaitonCommand {
    public readonly name = "seed";
    public readonly description = "Seeds the database";

    public register(): void {
        this.cli.command(this.name).action(() => console.log("Seeding..."));
    }
}
```

`bun raiton seed` runs the command. The `.raiton/cli` folder must be
versioned; the generated `.gitignore` ignores `.raiton/*` but re-includes
`!.raiton/cli/`. A skeleton is available via
`bun raiton generate command seed`.

Packages installed in `node_modules` can also provide commands
and customize the CLI. They must be listed in `main.console.ts`:

```typescript
import { defineCli } from "raiton/core";

export default defineCli({
    packages: ["@acme/admin-cli"],
});
```

Each package exposes its entry via `main.console.ts`, `package.json#raiton.cli`
or `exports["./cli"]`.

## Debugging with an AI agent

Debug surfaces are opt-in and disabled by default in production.

```bash
bun raiton call GET /api/items/:id --param id=42 --json
bun raiton requests --since 5m
bun raiton explain --last --json
bun raiton verify --json
bun raiton mcp debug --stdio        # or --http --port 5711
```

- route resolution and local validation before sending;
- bounded, redacted log and explanations with timeline, source and actions;
- debug MCP server (`routes.list`, `routes.call`, `requests.explain`, `manifest.get`, …);
- errors enriched with expected, received, location and `hint` in development.

See [docs/user-guide/debug.md](docs/user-guide/debug.md).

## Supported runtimes

Raiton automatically detects the runtime environment and adapts its server:

- **Bun**: Uses `Bun.serve`.
- **Node.js**: Adapter for Node HTTP servers.
- **Deno**: Uses `Deno.serve`.

## API documentation

For application usage, see the developer guide: [docs/user-guide/README.md](docs/user-guide/README.md)

Example

```typescript
import { Controllable, Get, ApiOkResponse, ApiResponse } from "raiton/framework";

@Controllable("/users")
export class UserController {
    @Get()
    @ApiOkResponse({
        description: "Returns a list of users",
        type: Array,
        isArray: true,
    })
    async getUsers() {
        return [
            { id: 1, name: "John Doe" },
            { id: 2, name: "Jane Smith" },
        ];
    }

    @Get("/:id")
    @ApiResponse({
        status: 200,
        description: "Returns the user if found",
        type: Object,
    })
    @ApiResponse({
        status: 404,
        description: "User not found",
    })
    async getUserById() {
        // ... implementation
        return { id: 1, name: "John Doe" };
    }
}
```

```typescript
import { Controllable, Get, ApiQuery } from "raiton/framework";

@Controllable("/users")
export class UserController {
    @Get()
    @ApiQuery("name", { description: "Filter by name", required: false, type: String })
    @ApiQuery("limit", { description: "Max results", required: false, type: Number })
    async getUsers(ctx) {
        const { name, limit } = ctx.query;
        // …
    }
}
```

## License

This project is licensed under MIT. See the [LICENSE](LICENSE) file for more details.

---

Built with ❤️ by **Y. Yannick GOBOU**
