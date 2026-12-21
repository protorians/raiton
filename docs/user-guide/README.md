# Developer guide

This folder describes how to use Raiton to create an API server.

> **Official documentation:** [protorians.github.io/raiton.docs](https://protorians.github.io/raiton.docs) — use the online guide for feature walkthroughs, runnable examples and the latest CLI checks. The local pages below remain the offline reference.

## Menu

| Chapter | Description |
|---|---|
| [getting-started.md](getting-started.md) | Start a server with `source/main.ts` and `raiton.config.ts` |
| [config.md](config.md) | Configure `raiton.config.ts` and the project root |
| [architecture.md](architecture.md) | Structure the project by domain |
| [modules.md](modules.md) | Bolt (module) core: capabilities, adapters, lifecycle |
| [agents.md](agents.md) | AI providers, agents, tools, memory, guardrails |
| [vault.md](vault.md) | Encryption, key rotation and crypto-shredding |
| [pqc.md](pqc.md) | Post-quantum envelopes, signatures, key lifecycle and migration |
| [kits.md](kits.md) | Domain kits, compliance and scaffold |
| [api/README.md](api/README.md) | Declare routes, parameters and responses |
| [decorators/README.md](decorators/README.md) | Use controller, parameter, injection and OpenAPI decorators |
| [runtime.md](runtime.md) | Choose and configure the runtime |
| [bun-1.5.md](bun-1.5.md) | Bun 1.5 migration, integrated tooling, new APIs, security and benchmarks |
| [build.md](build.md) | Typecheck preflight, Bun/esbuild backends, AOT compile, archives and library types |
| [env.md](env.md) | Read environment variables |
| [encryption.md](encryption.md) | Hash and verify secrets |
| [injection.md](injection.md) | Inject services and separate business logic |
| [orm.md](orm.md) | Generate a Prisma, Drizzle, TypeORM, Kysely or Sequelize integration kit |
| [artifact-bridge.md](artifact-bridge.md) | Mount artifacts from packages, non-convention files, middleware and hooks |
| [hooks.md](hooks.md) | Lifecycle hooks and artifact hooks (`@Hookable`, `@HookFor`, `@Before`, `@After`, `@Around`, `@OnError`) |
| [middleware.md](middleware.md) | Run cross-cutting rules on requests |
| [responses.md](responses.md) | Structure responses and errors |
| [contracts.md](contracts.md) | Schema-first contracts: validation, types, OpenAPI and client |
| [observability.md](observability.md) | Correlation, metrics, traces and graceful shutdown |
| [debug.md](debug.md) | Invoke, explain, replay and verify with an AI agent |
| [recipes/README.md](recipes/README.md) | Recipes runnable by feature |
| [body-parser.md](body-parser.md) | Read JSON, forms and files |
| [security.md](security.md) | HTTP security, CORS, rate-limit, body-limit |
| [cache.md](cache.md) | ETag (validation) and route cache (`@Cache`) |
| [health-check.md](health-check.md) | Control endpoint and health checks |
| [https.md](https.md) | HTTPS, certificates and environments |
| [openapi/README.md](openapi/README.md) | Generate and document the API |
| [sockets.md](sockets.md) | Declare and manage sockets |
| [mcp.md](mcp.md) | Expose tools, prompts and resources via the MCP protocol |
| [scheduler.md](scheduler.md) | Schedule tasks (cron, interval) and manage queues |
| [events/README.md](events/README.md) | Business events, subscribers, transports, reliability and outbox |
| [recipes/authentication.md](recipes/authentication.md) | Passport authentication: JWT, API key, session, OAuth2/OIDC, roles |
| [recipes/graphql.md](recipes/graphql.md) | GraphQL API: TypeBox schemas, resolvers, errors, subscriptions, limits |
| [recipes/queues.md](recipes/queues.md) | Bull/BullMQ job queues: workers, processors, operations |
| [recipes/cqrs.md](recipes/cqrs.md) | CQRS: commands, queries, handlers, pipeline, idempotence |
| [tutorial.md](tutorial.md) | Build a complete mini API end to end |
| [plugins.md](plugins.md) | Overview of built-in plugins |
| [types.md](types.md) | Understand the types useful to the developer |
| [cli.md](cli.md) | Development, build and start flow |
| [best-practices.md](best-practices.md) | Organization recommendations |

## Recommended path

1. read [getting-started.md](getting-started.md)
2. read [config.md](config.md)
3. read [architecture.md](architecture.md)
4. read [api/README.md](api/README.md)
5. read [decorators/README.md](decorators/README.md)
6. read [runtime.md](runtime.md)
7. read [env.md](env.md)
8. read [encryption.md](encryption.md)
9. read [injection.md](injection.md)
10. read [orm.md](orm.md)
11. read [middleware.md](middleware.md)
12. read [responses.md](responses.md)
13. read [contracts.md](contracts.md)
14. read [observability.md](observability.md)
15. read [body-parser.md](body-parser.md)
16. read [security.md](security.md)
17. read [https.md](https.md)
18. read [openapi/README.md](openapi/README.md)
19. read [sockets.md](sockets.md)
20. read [mcp.md](mcp.md)
21. read [scheduler.md](scheduler.md)
22. read [events/README.md](events/README.md)
23. read [health-check.md](health-check.md)
24. read [types.md](types.md)
25. read [tutorial.md](tutorial.md)
26. read [plugins.md](plugins.md)
27. read [cli.md](cli.md)
28. read [build.md](build.md)
29. read [bun-1.5.md](bun-1.5.md)

## What this guide covers

- the bootstrap in `source/main.ts`
- project configuration via `raiton.config.ts`
- a modular organization by domain
- routes, controllers and responses
- service injection
- ORM integration kits (Prisma, Drizzle, TypeORM, Kysely, Sequelize)
- security and documentation plugins
- the HTTPS protocol and certificate management
- health endpoints and checks (health-check)
- task scheduling and queues (scheduler)
- the event runtime (contracts, subscribers, transports, outbox)
- the local `dev` / `build` / `start` cycle

> **Navigation:** [← docs/](../README.md) | [← contributors](../contributors/README.md)
