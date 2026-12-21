# Configuration

> **Navigation:** [← getting-started](getting-started.md) | [architecture →](architecture.md)

The `raiton.config.ts` file describes the project root and a few global options.

## Why use it

- define the `rootDir`
- centralize the application's base values
- keep the bootstrap clean

## Example

```typescript
export default {
  rootDir: "./source",
  version: "0.10.0",
  port: 5711,
  hostname: "0.0.0.0",
  protocole: "http",
  pathname: "/",
  artifacts: {
    types: ["controller", "socket", "service"]
  }
}
```

## Debug runtime

```typescript
export default {
  rootDir: "./source",
  debug: {
    enabled: true,                       // false hors développement par défaut
    journal: {enabled: true, capture: "full", capacity: 1_000, maxBodyBytes: 65_536},
    http: {enabled: true, basePath: "/__raiton", loopbackOnly: true},
    mcp: {enabled: true, path: "/__raiton/mcp"},
    replay: {allowUnsafeMethods: false},
  },
}
```

See [debug.md](debug.md) for commands, MCP transports and security rules.

## ORM

Raiton remains agnostic, but the project can declare the persistence layer it
uses. The CLI, the manifest and your own tools then read the same choice.

```typescript
export default {
  rootDir: "./source",
  // Forme courte
  orm: "prisma",
}
```

To specify the generated kit directory and the provider wiring:

```typescript
export default {
  rootDir: "./source",
  orm: {
    type: "prisma",
    directory: "source/database",       // défaut : source/database
    token: "prisma",                    // défaut : nom de l'ORM
    connectionStringEnv: "DATABASE_URL", // défaut : DATABASE_URL
  },
}
```

Supported values: `prisma`, `drizzle`, `typeorm`, `kysely` and `sequelize`.
An unknown name, an object without `type` or an absolute/out-of-project directory
blocks startup. The resolved configuration is available with
`RaitonConfig.getOrm()`.

## Authentication

Authentication is opt-in. Without `auth.enabled`, no strategy is loaded, no
session is created and no route is implicitly protected.

```typescript
export default {
  rootDir: "./source",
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
      "api-key": {
        type: "api-key",
        header: "x-api-key",
        verify: "ApiKeyVerifier", // token injectable
      },
    },
    session: {
      enabled: false,
      store: "memory", // "redis" en production
      cookie: {name: "raiton.sid", secretEnv: "AUTH_SESSION_SECRET", sameSite: "lax"},
      rotate: true,
      csrf: true,
    },
    roles: {source: "roles", match: "exact"},
    scopes: {source: "scopes", separator: " ", match: "exact"},
  },
}
```

Secrets are always read from an environment variable
(`secretEnv`, `jwksUrlEnv`, `clientIdEnv`, `clientSecretEnv`). An unknown
strategy, one that is not installed, or one without a verifier makes startup
fail with a stable code. See [recipes/authentication.md](recipes/authentication.md).

## GraphQL

GraphQL is an isolated plugin: it modifies neither the REST router nor the contracts.

```typescript
export default {
  rootDir: "./source",
  graphql: {
    enabled: true,
    path: "/graphql",
    graphiql: "auto",       // développement uniquement
    introspection: "auto",  // désactivée en production par défaut
    limits: {depth: 10, complexity: 1000, aliases: 50, timeoutMs: 5000},
    subscriptions: {enabled: false, transports: ["sse"]},
  },
}
```

Schemas come from TypeBox (`defineType`, `@Arg`). The manifest exposes the
SDL, the hash, the operations and the runtime capabilities. See
[recipes/graphql.md](recipes/graphql.md).

## Bull/BullMQ job queues

Queues are opt-in. Without `bull.enabled`, no Redis client, worker or
connection is created. Without `connection`, the in-memory backend is used for
development and tests.

```typescript
export default {
  rootDir: "./source",
  bull: {
    enabled: true,
    connection: {urlEnv: "REDIS_URL"},
    prefix: "raiton:jobs",
    defaultJobOptions: {attempts: 3, backoff: {type: "exponential", delay: 1000}},
    queues: {
      emails: {concurrency: 5, rateLimit: {max: 100, duration: 60000}},
      reports: {concurrency: 1, timeoutMs: 30000},
    },
    health: {enabled: true},
    board: {enabled: false, path: "/queues", strategy: "jwt", roles: ["admin"]},
    shutdownTimeoutMs: 10000,
  },
}
```

BullMQ and Redis remain optional dependencies. See
[recipes/queues.md](recipes/queues.md).

## CQRS

CQRS is opt-in and does not replace `EventBus`: a command has exactly one
handler, an event is broadcast to zero or more subscribers.

```typescript
export default {
  rootDir: "./source",
  cqrs: {
    enabled: true,
    maxDepth: 8,
    timeoutMs: 5000,
    allowCommandDispatchFromQuery: false,
    idempotency: {enabled: true, ttlMs: 60000},
    events: {enabled: true, outbox: false},
    async: {enabled: false, transport: "inline"},
  },
}
```

See [recipes/cqrs.md](recipes/cqrs.md).

## Loading and validation

Documented loading order:

```text
raiton.config.ts → .mts → .cts → .js → .mjs → .cjs → .json
```

Configuration is validated **before the port opens**. An invalid value
produces per-field errors and prevents listening. The published JSON schema is
available in `docs/generated/config-schema.json` or via
`raiton inspect --config-schema`.

## How to use it

- place the file at the project root
- keep `source/main.ts` as the application entry point
- adjust `rootDir` if your source code is not in `source/`
- use `defineConfigSync` for typing and validation at definition time

## Advantages

- readable configuration
- clear separation between code and runtime

## Drawbacks

- the project must follow a loading convention
- options must stay consistent with the bootstrap

---

[← getting-started](getting-started.md) | [architecture →](architecture.md)

## Post-quantum encryption

PQC is opt-in and disabled by default. A valid configuration is validated
before the server listens:

```typescript
export default {
  rootDir: "./source",
  pqc: {
    enabled: true,
    provider: "auto",
    defaultScheme: "hybrid-x25519-ml-kem-768",
    defaultSignature: "ml-dsa-65",
    enforceHybrid: true,
    allowLegacyDecrypt: false,
    defaultKeyId: "app-pqc",
    maxPayloadBytes: 16 * 1024 * 1024,
  },
}
```

Unknown schemes or signature algorithms block startup with the supported list.
See [pqc.md](pqc.md) for usage, key lifecycle and migration.

## Bun 1.5 options

All new fields are additive, validated and disabled by default. Existing
configurations without them keep their previous behavior.

```typescript
export default {
  rootDir: "./source",
  http2: false,                 // opt-in Bun HTTP/2, requires https.enabled + certificate
  reusePort: false,             // never inferred from development: false
  idleTimeout: 30,              // seconds, integer 0..960
  compression: {
    enabled: false,
    threshold: 1024,            // or minBytes
    encodings: ["br", "gzip"],  // br|gzip|deflate
    level: 6,                   // optional 0..11
  },
  websocket: {
    backpressure: {enabled: true, highWaterMark: 64, maxBytes: 1_048_576},
  },
  http: {
    allowedHosts: ["localhost"],
    session: {
      proxy: "http://proxy:8080", // or false, or {url, headers, respectNoProxy}
      tls: {ca: ["..."], rejectUnauthorized: true},
      keepAlive: {enabled: true, idleTimeout: 30, maxIdleSockets: 8},
      unix: "/tmp/app.sock",
    },
  },
  security: {
    disallowCodeGeneration: false, // true | "strict"
    allowedHosts: ["localhost"],
  },
  artifacts: {
    mode: "scan",                 // "scan" (default) | "glob" | "static"
  },
  build: {
    backend: "esbuild",           // "bun" for Bun.build()
    aot: false,
    trim: false,
    outfile: undefined,
    outdir: undefined,
    assets: [],
    sourcemap: "external",
    obfuscate: false,
    allowCodeFromDisk: false,
    explain: false,
    noCompileRuntime: false,
    aotOrder: [],
    development: false,
    autoloadBunfig: false,
    autoloadDotenv: false,
    disallowCodeGeneration: false,
    dts: false,
    library: false,
    loaders: {".txt": "text"},
  },
}
```

Validation rejects `http2: true` without a non-empty TLS certificate/key,
out-of-range `idleTimeout`, invalid compression encodings/thresholds/levels,
invalid loader maps and malformed HTTP session/security/websocket options before
the port opens. See [bun-1.5.md](bun-1.5.md) and [build.md](build.md).
