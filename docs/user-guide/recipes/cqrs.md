# Recipe — CQRS

A **command** is an imperative processing with exactly one handler. A
**query** is a read with exactly one handler. An **event** remains a
broadcast to zero or more subscribers and is not replaced by CQRS.

## Declare the contracts

```ts
import {defineCommand, defineQuery, t} from "raiton/contracts"

export const CreateUser = defineCommand({
  name: "user.create",
  version: 1,
  payload: t.object({email: t.string().email(), name: t.string().min(2)}),
  result: t.object({id: t.string(), email: t.string()}),
})

export const GetUser = defineQuery({
  name: "user.get",
  version: 1,
  payload: t.object({id: t.string()}),
})
```

## Declare the handlers

```ts
import {CommandHandler, QueryHandler} from "raiton/cqrs"

@CommandHandler(CreateUser, {roles: ["admin"]})
export class CreateUserHandler {
  constructor(private readonly users: UsersRepository) {}

  async handle(command: Command<typeof CreateUser>, ctx: CommandContext) {
    return this.users.create(command.payload)
  }
}

@QueryHandler(GetUser)
export class GetUserHandler {
  async handle(query: Query<typeof GetUser>) {
    return this.users.findById(query.payload.id)
  }
}
```

The payload is validated before the handler. A duplicate handler is rejected with
`DUPLICATE_COMMAND_HANDLER` / `DUPLICATE_QUERY_HANDLER`; a missing handler
with `COMMAND_HANDLER_NOT_FOUND` / `QUERY_HANDLER_NOT_FOUND`.

## Use the buses

```ts
@Controllable("/users")
export class UsersController {
  constructor(private readonly commands: CommandBus, private readonly queries: QueryBus) {}

  @Post("/")
  create(@Body() input: {email: string; name: string}) {
    return this.commands.execute(CreateUser, input)
  }

  @Get("/:id")
  get(@Param("id") id: string) {
    return this.queries.execute(GetUser, {id})
  }
}
```

## Cross-cutting pipeline

```ts
import {
  loggingMiddleware,
  metricsMiddleware,
  authorizationMiddleware,
  idempotencyMiddleware,
  transactionMiddleware,
  MemoryIdempotencyStore,
} from "raiton/cqrs"

commandBus.pipeline.use(loggingMiddleware)
commandBus.pipeline.use(metricsMiddleware)
commandBus.pipeline.use(authorizationMiddleware)
commandBus.pipeline.use(idempotencyMiddleware(new MemoryIdempotencyStore(), 60_000))
commandBus.pipeline.use(transactionMiddleware(async () => ({
  id: "uow",
  begin: () => db.begin(),
  commit: () => db.commit(),
  rollback: () => db.rollback(),
})))
```

The authorization middleware reads the principal from spec 006. By default, a
query handler cannot dispatch a command; enable
`cqrs.allowCommandDispatchFromQuery` to allow it explicitly.

## Configuration

```ts
cqrs: {
  enabled: true,
  maxDepth: 8,
  timeoutMs: 5000,
  idempotency: {enabled: true, ttlMs: 60000},
  events: {enabled: true, outbox: false},
  async: {enabled: false, transport: "inline"},
}
```

## Operations

```bash
raiton cqrs list --json
raiton cqrs graph --json
raiton cqrs check --json
```

The manifest exposes commands, queries, handlers, versions and results. HMR
atomically replaces a handler and refuses a second registration for the same
contract.
