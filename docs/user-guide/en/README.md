# Raiton user guide (English)

This is the English reference for the same contract as the French guide.

## Start

```bash
bun raiton new my-api --template api --runtime bun --yes
cd my-api
bun raiton dev
```

- `GET /api/health` — health check.
- Example controller route under `/api/<project>`.
- `bun test` — generated tests.

## Configuration

`raiton.config.ts` is typed and validated before the port opens. Invalid fields prevent listening and report each field.

```ts
import {defineConfigSync} from "raiton/core"

export default defineConfigSync({
  rootDir: "./source",
  port: 5711,
  prefix: "/api",
  observability: {mode: "off"},
  validation: {responses: "auto"},
})
```

## Contracts

One schema feeds runtime validation, TypeScript types, OpenAPI and the generated client:

```ts
import {t} from "raiton/contracts"

export const CreateUser = t.object({email: t.string().email()})
export type CreateUser = t.infer<typeof CreateUser>
```

Use `@Input(CreateUser)` / `@Output(User)`. Invalid input is rejected before the handler with a stable `VALIDATION_ERROR` payload.

## CLI

All diagnostic and generation commands support `--json`, stable exit codes and non-interactive operation.

```bash
raiton generate orm:prisma source/database
raiton routes --json
raiton inspect --json
raiton why GET /api/users/:id
raiton doctor --json
raiton openapi export --out openapi.json
raiton client --out ./sdk
raiton contract check --baseline openapi.baseline.json
raiton mcp list --json
raiton mcp conformance --json
raiton mcp serve math --http --port 5711
raiton auth check --json
raiton graphql schema --json
raiton queue list --json
raiton cqrs list --json
raiton docs agents
```

`dev`, `build` and `start` emit newline-delimited lifecycle events (`starting`, `ready`, `built`, `spawned`) with `--json`.

Exit codes: `0` success, `1` usage, `2` missing prerequisite, `3` file conflict, `4` diagnostic failure.

## ORM integration

Raiton stays persistence-agnostic and generates the wiring for the ORM you choose:

```bash
raiton generate orm:prisma source/database
raiton generate orm:drizzle source/database
raiton generate orm:typeorm source/database
raiton generate orm:kysely source/database
raiton generate orm:sequelize source/database
```

Declare the selected ORM in `raiton.config.ts` so the CLI, manifest and your
tooling share the same value:

```ts
export default {
  rootDir: "./source",
  orm: "prisma",
}
```

The target is a relative directory. Each command writes a provider, a generic
repository, a service with `ping()` and transactions, and an `index.ts`. It does
not install dependencies or create migrations. See [../orm.md](../orm.md).

## MCP

```ts
@McpServer({name: "math", path: "/mcp"})
export class MathServer {
  @McpTool({name: "add", annotations: {readOnlyHint: true}})
  add(@McpArg("a", "First", Number) a: number, @McpArg("b", "Second", Number) b: number) {
    return {result: a + b}
  }
}
```

- HTTP and stdio transports share the same conformance suite.
- Destructive tools are hidden unless `mcp.exposeDestructive` or the server option is explicit.
- Tool calls are audited and secrets are redacted.

## Observability

See [observability](../observability.md) for correlation ids, Prometheus metrics, OTLP traces and graceful shutdown.

## Authentication

Passport-compatible strategies are opt-in. `auth.enabled` installs the strategy
registry and session store only when requested; undecorated routes stay public.

```ts
export default {
  auth: {
    enabled: true,
    defaultStrategy: "jwt",
    strategies: {jwt: {type: "jwt", jwksUrlEnv: "AUTH_JWKS_URL", audience: "api"}},
    session: {enabled: false, cookie: {name: "raiton.sid", secretEnv: "AUTH_SESSION_SECRET"}},
  },
}
```

Use `@Authenticate`, `@Public`, `@CurrentUser`, `@Roles` and `@Scopes`.
See [recipes/authentication.md](../recipes/authentication.md).

## GraphQL

Enable the isolated GraphQL plugin; it never changes the REST router.

```ts
export default {
  graphql: {
    enabled: true,
    path: "/graphql",
    graphiql: "auto",
    introspection: "auto",
    limits: {depth: 10, complexity: 1000},
  },
}
```

Declare resolvers with `@Resolver`, `@Query`, `@Mutation`, `@Arg` and
`@GqlContext`. See [recipes/graphql.md](../recipes/graphql.md).

## Queues

Bull/BullMQ is optional; the in-memory backend serves development and tests.

```ts
export default {
  bull: {
    enabled: true,
    connection: {urlEnv: "REDIS_URL"},
    queues: {emails: {concurrency: 5}},
  },
}
```

Use `@Processor`, `@Process` and `@InjectQueue`. Destructive CLI commands require
`--yes`. See [recipes/queues.md](../recipes/queues.md).

## CQRS

A command and a query each have exactly one handler; domain events remain on
`EventBus`.

```ts
export default {
  cqrs: {
    enabled: true,
    maxDepth: 8,
    idempotency: {enabled: true, ttlMs: 60000},
  },
}
```

Use `defineCommand`, `defineQuery`, `@CommandHandler` and `@QueryHandler`.
See [recipes/cqrs.md](../recipes/cqrs.md).
