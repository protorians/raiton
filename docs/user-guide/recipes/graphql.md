# Recipe — GraphQL API

GraphQL is an isolated plugin: the REST router is not modified. Disabled, it
mounts no route and loads neither schema nor introspection.

## Enable the endpoint

```ts
// raiton.config.ts
export default {
  graphql: {
    enabled: true,
    path: "/graphql",
    graphiql: "auto",       // développement uniquement
    introspection: "auto",  // désactivée en production par défaut
    limits: {depth: 10, complexity: 1000, aliases: 50, timeoutMs: 5000},
    subscriptions: {enabled: true, transports: ["sse"]},
  },
}
```

## Declare a resolver

```ts
import {t} from "raiton/contracts"
import {Resolver, Query, Mutation, Arg, GqlContext, GqlCurrentUser, defineType} from "raiton/graphql"

export const User = defineType("User", t.object({
  id: t.string(),
  email: t.string().email(),
  name: t.string(),
}))

@Resolver("User")
export class UsersResolver {
  constructor(private readonly users: UsersService) {}

  @Query("user", {result: User})
  @Arg("id", t.string())
  async user(@Arg("id") id: string) {
    return this.users.findById(id)
  }

  @Mutation("createUser", {result: User})
  @Arg("input", t.object({email: t.string().email(), name: t.string().min(2)}))
  async create(@Arg("input") input: {email: string; name: string}, @GqlContext() ctx) {
    return this.users.create(input)
  }
}
```

An invalid argument is rejected before the resolver with
`extensions.code: "VALIDATION_ERROR"`. Partial errors carry a `path`
and the other fields remain resolved.

## Authentication

The guards from spec 006 apply to resolvers:

```ts
@Resolver("User")
@Authenticate("jwt")
export class UsersResolver {
  @Query("me", {result: User})
  me(@GqlCurrentUser() user: {id: string}) {
    return this.users.findById(user.id)
  }

  @Mutation("deleteUser")
  @Roles("admin")
  remove(...) {}
}
```

`UNAUTHENTICATED` and `FORBIDDEN` are mapped to `extensions.code`.

## Operations and SDL

```bash
raiton graphql schema --json
raiton graphql operations --json
raiton graphql check --baseline .raiton/manifest.json --json
```

The manifest exposes the SDL, the hash, the operations, the resolvers and the
security limits. HMR reload rebuilds the schema then swaps it atomically.

## Subscriptions

A `@Subscription("events", {result: EventType})` resolver can return an
`AsyncIterable`. The plugin exposes SSE via `Accept: text/event-stream`; a
WebSocket transport is advertised only if it is available on the runtime.
