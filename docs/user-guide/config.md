# Configuration

> **Navigation :** [← getting-started](getting-started.md) | [architecture →](architecture.md)

Le fichier `raiton.config.ts` décrit la racine du projet et quelques options globales.

## Pourquoi utilisé

- définir le `rootDir`
- centraliser les valeurs de base de l’application
- garder le bootstrap propre

## Exemple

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

Voir [debug.md](debug.md) pour les commandes, les transports MCP et les règles
de sécurité.

## ORM

Raiton reste agnostique, mais le projet peut déclarer la couche de persistance
utilisée. Le CLI, le manifeste et vos propres outils lisent alors le même choix.

```typescript
export default {
  rootDir: "./source",
  // Forme courte
  orm: "prisma",
}
```

Pour préciser le répertoire du kit généré et le pilotage du provider :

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

Valeurs supportées : `prisma`, `drizzle`, `typeorm`, `kysely` et `sequelize`.
Un nom inconnu, un objet sans `type` ou un répertoire absolu/hors projet bloque
le démarrage. La configuration résolue est accessible avec
`RaitonConfig.getOrm()`.

## Authentification

L'authentification est opt-in. Sans `auth.enabled`, aucune stratégie n'est
chargée, aucune session n'est créée et aucune route n'est protégée implicitement.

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

Les secrets sont toujours lus depuis une variable d'environnement
(`secretEnv`, `jwksUrlEnv`, `clientIdEnv`, `clientSecretEnv`). Une stratégie
inconnue, non installée ou sans vérificateur fait échouer le démarrage avec un
code stable. Voir [recipes/authentication.md](recipes/authentication.md).

## GraphQL

GraphQL est un plugin isolé : il ne modifie ni le routeur REST ni les contrats.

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

Les schémas viennent de TypeBox (`defineType`, `@Arg`). Le manifeste expose le
SDL, le hash, les opérations et les capacités runtime. Voir
[recipes/graphql.md](recipes/graphql.md).

## Files de jobs Bull/BullMQ

Les files sont opt-in. Sans `bull.enabled`, aucun client Redis, worker ou
connexion ne sont créés. Sans `connection`, le backend mémoire sert au
développement et aux tests.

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

BullMQ et Redis restent des dépendances optionnelles. Voir
[recipes/queues.md](recipes/queues.md).

## CQRS

CQRS est opt-in et ne remplace pas `EventBus` : une commande a exactement un
handler, un événement est diffusé à zéro ou plusieurs abonnés.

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

Voir [recipes/cqrs.md](recipes/cqrs.md).

## Chargement et validation

Ordre de chargement documenté :

```text
raiton.config.ts → .mts → .cts → .js → .mjs → .cjs → .json
```

La configuration est validée **avant l’ouverture du port**. Une valeur
invalide produit des erreurs par champ et empêche l’écoute. Le schéma JSON
publié est disponible dans `docs/generated/config-schema.json` ou via
`raiton inspect --config-schema`.

## Comment l’utiliser

- placez le fichier à la racine du projet
- gardez `source/main.ts` comme point d’entrée applicatif
- ajustez `rootDir` si votre code source n’est pas dans `source/`
- utilisez `defineConfigSync` pour le typage et la validation à la définition

## Avantages

- configuration lisible
- séparation claire entre code et runtime

## Inconvénients

- le projet doit suivre une convention de chargement
- les options doivent rester cohérentes avec le bootstrap

---

[← getting-started](getting-started.md) | [architecture →](architecture.md)
