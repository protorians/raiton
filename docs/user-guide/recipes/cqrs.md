# Recette — CQRS

Une **commande** est un traitement impératif à exactement un handler. Une
**requête** est une lecture à exactement un handler. Un **événement** reste une
diffusion à zéro ou plusieurs abonnés et n'est pas remplacé par CQRS.

## Déclarer les contrats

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

## Déclarer les handlers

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

Le payload est validé avant le handler. Un doublon de handler est refusé avec
`DUPLICATE_COMMAND_HANDLER` / `DUPLICATE_QUERY_HANDLER` ; un handler manquant
avec `COMMAND_HANDLER_NOT_FOUND` / `QUERY_HANDLER_NOT_FOUND`.

## Utiliser les bus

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

## Pipeline transverse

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

Le middleware d'autorisation lit le principal de la spec 006. Par défaut, un
handler de requête ne peut pas dispatcher de commande ; activez
`cqrs.allowCommandDispatchFromQuery` pour l'autoriser explicitement.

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

## Exploitation

```bash
raiton cqrs list --json
raiton cqrs graph --json
raiton cqrs check --json
```

Le manifeste expose commandes, requêtes, handlers, versions et résultats. Le HMR
remplace atomiquement un handler et refuse un second enregistrement pour le même
contrat.
