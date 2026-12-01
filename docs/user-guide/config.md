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
