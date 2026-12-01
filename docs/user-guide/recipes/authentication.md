# Recette — Authentification Passport

Toutes les fonctionnalités sont **opt-in**. Sans `auth.enabled`, aucune stratégie
n'est chargée et aucune route n'est protégée.

## Configurer une stratégie JWT

```ts
// raiton.config.ts
export default {
  auth: {
    enabled: true,
    defaultStrategy: "jwt",
    strategies: {
      jwt: {
        type: "jwt",
        jwksUrlEnv: "AUTH_JWKS_URL",
        issuer: "https://issuer.example.com",
        audience: "api",
        algorithms: ["RS256"],
      },
    },
  },
}
```

```ts
import {Controllable} from "raiton/framework/decorators"
import {Get} from "raiton/framework/decorators"
import {Authenticate, CurrentUser} from "raiton/auth"

@Controllable("/users")
@Authenticate("jwt")
export class UsersController {
  @Get("/me")
  me(@CurrentUser() user: {id: string}) {
    return user
  }
}
```

Une requête sans token renvoie `401` avec `code: "UNAUTHENTICATED"` et
`WWW-Authenticate: Bearer`. Un token expiré, mal signé ou destiné à une autre
audience est rejeté avant le handler.

## Clé API

```ts
auth: {
  enabled: true,
  strategies: {
    "api-key": {
      type: "api-key",
      header: "x-api-key",
      verify: "ApiKeyVerifier", // token injectable
    },
  },
}
```

```ts
import {Injectable} from "raiton/framework/decorators"

@Injectable()
export class ApiKeyVerifier {
  async verify(key: string) {
    const user = await this.users.findByApiKey(key)
    return user ? {id: user.id, roles: user.roles, scopes: user.scopes} : false
  }
}
```

## Session serveur

```ts
auth: {
  enabled: true,
  strategies: {jwt: {type: "jwt", secretEnv: "AUTH_JWT_SECRET"}},
  session: {
    enabled: true,
    store: "memory", // "redis" en production
    cookie: {name: "raiton.sid", secretEnv: "AUTH_SESSION_SECRET", sameSite: "lax"},
    csrf: true,
  },
}
```

Le cookie est signé, `HttpOnly`, `Secure` en production. Après un logout,
l'ancien cookie est rejeté. La rotation d'identifiant invalide l'ancien id.

## OAuth2 / OIDC

```ts
auth: {
  enabled: true,
  strategies: {
    oidc: {
      type: "oidc",
      authorizationUrl: "https://issuer.example.com/authorize",
      tokenUrl: "https://issuer.example.com/token",
      userInfoUrl: "https://issuer.example.com/userinfo",
      clientIdEnv: "OIDC_CLIENT_ID",
      clientSecretEnv: "OIDC_CLIENT_SECRET",
      redirectUrl: "https://app.example.com/auth/callback",
      pkce: true,
      verify: "OidcVerifier",
    },
  },
}
```

`state` et PKCE sont générés, conservés et vérifiés au callback. Un `state`
absent, expiré ou rejoué est rejeté.

## Rôles et scopes

```ts
@Get("/admin")
@Roles("admin")
@Scopes("users:write")
adminOnly() {}
```

Un principal authentifié sans le rôle ou le scope reçoit `403` `FORBIDDEN` ;
une requête sans credential reçoit `401` `UNAUTHENTICATED`.

## Routes publiques

```ts
@Get("/health")
@Public()
health() {
  return {ok: true}
}
```

Une route `@Public()` dans un contrôleur protégé reste accessible et
`@CurrentUser()` y retourne `null`.

## Diagnostic

```bash
raiton auth strategies --json
raiton auth routes --json
raiton auth check --json
```

Les erreurs CLI exposent un code stable, la stratégie, le champ, la remédiation
et un lien de documentation. Les logs, le manifeste et les réponses publiques
n'exposent jamais `Authorization`, `Cookie`, un token ou un mot de passe.
