# Runnable recipes

Each public feature has a recipe: goal, complete file, command, expected output.
A recipe that does not run in CI is considered broken.

| Feature | Recipe | Command |
|---|---|---|
| Project creation | [new-project.md](new-project.md) | `raiton new demo --template api --yes` |
| Artifact generation | [generate.md](generate.md) | `raiton generate resource users` |
| ORM integration | [generate.md](generate.md), [../orm.md](../orm.md) | `raiton generate orm:prisma source/database` |
| Schema-first contracts | [contracts.md](contracts.md) | `raiton contract check --baseline baseline.json` |
| MCP HTTP + stdio | [mcp-stdio.md](mcp-stdio.md) | `raiton mcp conformance --json` |
| Manifest and discovery | [manifest.md](manifest.md) | `raiton inspect --json` |
| Observability | [observability.md](observability.md) | `RAITON_OBSERVABILITY=all raiton dev` |
| Passport authentication | [authentication.md](authentication.md) | `raiton auth check --json` |
| GraphQL API | [graphql.md](graphql.md) | `raiton graphql schema --json` |
| Bull/BullMQ queues | [queues.md](queues.md) | `raiton queue list --json` |
| CQRS | [cqrs.md](cqrs.md) | `raiton cqrs list --json` |
| Diagnostics | [doctor.md](doctor.md) | `raiton doctor --json` |

## Decorator coverage

| Decorator | Documentation |
|---|---|
| `@Controllable` | [../decorators/controllable.md](../decorators/controllable.md) |
| `@Get/@Post/@Put/@Patch/@Delete` | [../decorators/routes.md](../decorators/routes.md) |
| `@Body/@Query/@Param/@Headers/@Cookie` | [../decorators/parameters.md](../decorators/parameters.md) |
| `@Injectable/@Inject` | [../decorators/injection.md](../decorators/injection.md) |
| `@Middleware` | [../decorators/middleware.md](../decorators/middleware.md) |
| `@Guard` | [../decorators/guard.md](../decorators/guard.md) |
| `@Cache` | [../decorators/cache.md](../decorators/cache.md) |
| `@HealthCheck` | [../decorators/health-check.md](../decorators/health-check.md) |
| `@McpServer/@McpTool/@McpArg` | [../decorators/mcp.md](../decorators/mcp.md) |
| `@Scheduler` | [../decorators/scheduler.md](../decorators/scheduler.md) |
| `@Authenticate/@AuthGuard/@Public` | [authentication.md](authentication.md) |
| `@CurrentUser/@Roles/@Scopes` | [authentication.md](authentication.md) |
| `@Resolver/@Query/@Mutation/@Subscription/@Arg` | [graphql.md](graphql.md) |
| `@Processor/@Process/@OnWorkerEvent/@InjectQueue` | [queues.md](queues.md) |
| `@CommandHandler/@QueryHandler` | [cqrs.md](cqrs.md) |
| `@Socket` | [../decorators/socket.md](../decorators/socket.md) |
| `@ApiOperation/@ApiResponse/@ApiProperty` | [../decorators/api-operation.md](../decorators/api-operation.md) |
| `@Input/@Output` | [contracts.md](contracts.md) |
