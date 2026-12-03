# Security Plugins

**Files:** `source/framework/plugins/security/`
**Import:** `import { Security } from "raiton/framework"`

> **Navigation:** [← openapi.md](openapi.md) | [↑ plugins/](README.md)

The `Security` class groups 6 security middlewares.

```typescript
class Security {
  static headers       // secureHeaders (activé automatiquement)
  static cors          // secureCors(options?)
  static csrf          // secureCsrf(options?) — [Documentation CSRF](csrf.md)
  static rateLimit     // secureRateLimit(options?)
  static bodyLimit     // secureBodyLimit(options?)
  static methodGuard   // secureMethodGuard(options?)
}
```

## `Security.headers` (automatic)

Adds HTTP security headers to every response. Enabled automatically by `Application.initialize()`.

```typescript
// En-têtes ajoutés :
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
X-XSS-Protection: 1; mode=block
Strict-Transport-Security: max-age=31536000; includeSubDomains
Content-Security-Policy: default-src 'self'
```

## `Security.cors(options?)`

Configurable CORS middleware.

```typescript
app.use(Security.cors({
  origin: "*",                                 // ou "https://example.com" ou ["https://a.com", "https://b.com"]
  methods: ["GET", "POST", "PUT", "DELETE"],   // Méthodes autorisées
  headers: ["Content-Type", "Authorization"],  // En-têtes autorisés
  credentials: true,                           // Support des cookies cross-origin
  maxAge: 86400,                               // Cache preflight (secondes)
  exposeHeaders: ["X-Request-Id"],             // En-têtes exposés au client
}))
```

### `origin` options

```typescript
// Toutes les origines (*)
origin: "*"

// Origine spécifique
origin: "https://monapp.com"

// Multiple origines
origin: ["https://app1.com", "https://app2.com"]

// Booléen — reflet de l'origine demandée
origin: true

// Fonction de validation personnalisée
origin: async (origin) => {
  return origin.endsWith(".example.com")
}
```

### Preflight behavior (OPTIONS)

If the request is an `OPTIONS` (CORS preflight):

1. Adds `Access-Control-Allow-Methods`
2. Adds `Access-Control-Allow-Headers`
3. If `maxAge` is defined, adds `Access-Control-Max-Age`
4. Responds with `204 No Content` (without passing to the next handler)

```typescript
// Exemple de réponse OPTIONS :
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH
Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With
```

## `Security.csrf(options?)`

CSRF protection middleware. Supports two modes: `double-submit` (stateless) and `synchronizer` (stateful).

```typescript
app.use(Security.csrf({
  mode: CSRFModeEnum.DOUBLE_SUBMIT,  // CSRFModeEnum.DOUBLE_SUBMIT | CSRFModeEnum.SYNCHRONIZER
  secret: process.env.CSRF_SECRET, // Secret HMAC (min 32 chars)
  cookieName: '_csrf',             // Nom du cookie
  headerName: 'X-CSRF-Token',     // Nom du header
  ttl: 3600_000,                   // TTL en ms (défaut: 1h)
  methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  skipPaths: ['/health'],
  clientDetection: {
    headerName: 'X-Client-Type',
    skipClients: ['mobile', 'desktop'],
  },
}))
```

**Associated files:**
- `source/framework/plugins/security/csrf.ts` — Main plugin
- `source/framework/utilities/csrf.util.ts` — Token utility
- `source/framework/decorators/csrf-guard.decorator.ts` — `@CsrfGuard` decorator
- `source/framework/decorators/csrf-token.decorator.ts` — `@CsrfToken` decorator
- [Complete CSRF documentation](csrf.md)

## `Security.bodyLimit(options?)`

Limits the size of request bodies.

```typescript
app.use(Security.bodyLimit({
  maxSize: 1024 * 1024,  // 1 MB
}))
```

Uses `parseBytes` from `source/core/bytes.util.ts` to accept strings:

```typescript
// parseBytes("1MB") → 1048576
// parseBytes("500KB") → 512000
```

## `Security.rateLimit(options?)`

Rate limiting middleware.

```typescript
app.use(Security.rateLimit({
  windowMs: 60 * 1000,      // Fenêtre : 1 minute
  maxRequests: 100,          // 100 requêtes max par fenêtre
}))
```

## `Security.methodGuard(options?)`

Restricts the allowed HTTP methods.

```typescript
app.use(Security.methodGuard({
  methods: ["GET", "POST", "PUT", "DELETE"],  // Méthodes autorisées
}))
```

## Example: enable everything

```typescript
import { Security } from "raiton/framework"

// Dans le constructeur de l'Application ou après
app
  .use(Security.cors({
    origin: "https://frontend.example.com",
    credentials: true,
  }))
  .use(Security.csrf({
    mode: CSRFModeEnum.DOUBLE_SUBMIT,
    secret: process.env.CSRF_SECRET,
    cookieOptions: { secure: true, sameSite: 'strict' }
  }))
  .use(Security.bodyLimit({ maxSize: "5MB" }))
  .use(Security.rateLimit({
    windowMs: 60_000,
    maxRequests: 60,
  }))
  .use(Security.methodGuard({
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
  }))
```

## Recommended registration order

```
1. Security.cors              → CORS preflight
2. Security.methodGuard       → Méthodes autorisées
3. Security.csrf              → Protection CSRF
4. Security.bodyLimit         → Taille max
5. Security.rateLimit         → Rate limiting
6. Security.headers           → En-têtes de sécurité (automatique)
7. bodyParserPlugin           → Parsing body (automatique)
8. Middleware personnalisés
```

---

[← openapi.md](openapi.md) | [↑ plugins/](README.md)
