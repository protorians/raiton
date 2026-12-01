# Recette — API GraphQL

GraphQL est un plugin isolé : le routeur REST n'est pas modifié. Désactivé, il
ne monte aucune route, ne charge ni schéma ni introspection.

## Activer l'endpoint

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

## Déclarer un resolver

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

Un argument invalide est rejeté avant le resolver avec
`extensions.code: "VALIDATION_ERROR"`. Les erreurs partielles portent un `path`
et les autres champs restent résolus.

## Authentification

Les guards de la spec 006 s'appliquent aux resolvers :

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

`UNAUTHENTICATED` et `FORBIDDEN` sont mappés vers `extensions.code`.

## Opérations et SDL

```bash
raiton graphql schema --json
raiton graphql operations --json
raiton graphql check --baseline .raiton/manifest.json --json
```

Le manifeste expose le SDL, le hash, les opérations, les resolvers et les
limites de sécurité. Le rechargement HMR reconstruit le schéma puis l'échange
atomiquement.

## Abonnements

Un resolver `@Subscription("events", {result: EventType})` peut retourner un
`AsyncIterable`. Le plugin expose SSE via `Accept: text/event-stream` ; un
transport WebSocket est annoncé uniquement s'il est disponible sur le runtime.
