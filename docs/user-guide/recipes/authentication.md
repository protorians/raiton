# Recipe — Passport authentication

All features are **opt-in**. Without `auth.enabled`, no strategy
is loaded and no route is protected.

## Configure a JWT strategy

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

A request without a token returns `401` with `code: "UNAUTHENTICATED"` and
`WWW-Authenticate: Bearer`. An expired, badly signed or wrong-audience token is
rejected before the handler.

## API key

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

## Server session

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

The cookie is signed, `HttpOnly`, `Secure` in production. After a logout,
the old cookie is rejected. Identifier rotation invalidates the old id.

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

`state` and PKCE are generated, stored and verified at the callback. A missing,
expired or replayed `state` is rejected.

## Roles and scopes

```ts
@Get("/admin")
@Roles("admin")
@Scopes("users:write")
adminOnly() {}
```

An authenticated principal without the role or scope receives `403` `FORBIDDEN`;
a request without credentials receives `401` `UNAUTHENTICATED`.

## Public routes

```ts
@Get("/health")
@Public()
health() {
  return {ok: true}
}
```

A `@Public()` route in a protected controller remains accessible and
`@CurrentUser()` returns `null` there.

## Diagnostics

```bash
raiton auth strategies --json
raiton auth routes --json
raiton auth check --json
```

CLI errors expose a stable code, the strategy, the field, the remediation
and a documentation link. Logs, the manifest and public responses
never expose `Authorization`, `Cookie`, a token or a password.
