<!-- raiton:generated:start -->
# AGENTS.md — Raiton conventions

This repository uses **Raiton** (raiton 6.22.0-beta.48).

## Official documentation

Use the online guide for feature walkthroughs and runnable examples:
[protorians.github.io/raiton.docs](https://protorians.github.io/raiton.docs).

## Deterministic commands

Always prefer the CLI over guessing conventions:

```bash
raiton routes --json      # mounted routes
raiton inspect --json     # versioned manifest (routes, DI, config, env, MCP)
raiton why GET /path      # source file + decorator for a route
raiton doctor --json      # actionable diagnostics
raiton mcp list --json    # MCP servers and tool exposure
raiton events list --json # event contracts, subscribers and transports
raiton auth check --json  # authentication strategies and protected routes
raiton graphql schema --json # generated GraphQL SDL and hash
raiton queue list --json  # queues, processors and backend
raiton cqrs list --json   # commands, queries and handlers
raiton hooks list --json  # lifecycle and artifact hooks
raiton hooks check --json # hook target/method/priority diagnostics
```

Machine-readable commands write a single JSON document on stdout and logs on stderr.
`dev`, `build` and `start` emit newline-delimited lifecycle events with `--json`.
Exit codes: 0 success, 1 usage, 2 prerequisite missing, 3 file conflict, 4 diagnostic failure.

## Project layout

- `source/main.ts` — default export receives the thread and calls `thread.setup({application}).run()`.
- `source/**/*.controller.ts` — controllers using `@Controllable` and `@Get/@Post/...`.
- `source/**/*.service.ts`, `.repository.ts`, `.dto.ts` — dependency-injected artifacts.
- `source/**/*.mcp.ts` — MCP servers using `@McpServer` / `@McpTool`.
- `source/**/*.resolver.ts` — GraphQL resolvers using `@Resolver` / `@Query`.
- `source/**/*.processor.ts` — queue processors using `@Processor` / `@Process`.
- `source/**/*.command-handler.ts`, `.query-handler.ts` — CQRS handlers.
- `source/**/*.auth-strategy.ts` — Passport-compatible strategy artifacts.
- `raiton.config.ts` — typed project configuration, validated before listening.

## Contracts

Define each route contract once with TypeBox:

```ts
import {t} from "raiton/contracts"

export const CreateUser = t.object({email: t.string().email()})
export type CreateUser = t.infer<typeof CreateUser>
```

Use `@Input(CreateUser)` and `@Output(User)`. Invalid input is rejected before the handler with
`{error: true, code: "VALIDATION_ERROR", details: [{path, code, message}]}`.

## Known traps

- Destructive MCP tools are hidden unless `mcp.exposeDestructive` or the server option is explicit.
- Output validation is enabled in development only by default; do not rely on it in production.
- Authentication, GraphQL, queues and CQRS are opt-in; disabled, they open no connection and protect no route implicitly.
- `@Public()` is the only way to expose a route inside an authenticated controller.
- GraphQL introspection and GraphiQL default to development only; mutations are rejected over GET.
- Queue commands that destroy data require `--yes`; BullMQ and Redis are optional dependencies.
- A command has exactly one handler; a query has exactly one handler. Domain events remain broadcast through `EventBus`.
- Generated agent files live at the project root (`AGENTS.md`, `CLAUDE.md`, `llms.txt`, `llms-full.txt`); do not edit them by hand, run `raiton docs agents`.
- Generated schemas, CLI reference and manifest live under `docs/generated`; do not edit them by hand.
- Never overwrite generated files without `--force`; use `--dry-run` first.

## Routes in this project

No route is currently mounted.

## MCP

No MCP server registered.
<!-- raiton:generated:end -->

## Contribution language

Always write the following in **English**:

- commit messages, using Conventional Commits (`feat:`, `fix:`, `docs:`,
  `chore:`, `test:`, `refactor:` with an optional scope such as
  `feat(controller): ...`);
- pull request titles and descriptions;
- CHANGELOG entries and release notes.

Existing French commits in the history stay as they are: do not rewrite or
translate them unless explicitly asked.
