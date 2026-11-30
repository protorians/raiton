# CLI et workflow

> **Navigation :** [← plugins](plugins.md) | [best-practices →](best-practices.md)

Le CLI couvre le cycle standard de développement d’une application Raiton.

## Pourquoi utilisé

- lancer rapidement un serveur en local
- vérifier le comportement pendant l’implémentation
- produire une version compilée pour la livraison ou le déploiement

Raiton fonctionne sur les trois runtimes majeurs : **Bun**, **Node.js** et **Deno**.

```bash
# Bun — exécution TypeScript native (aucune compilation requise)
bun raiton dev
bun raiton build
bun raiton start

# Node.js — le CLI est fourni sous forme de bundle JS (build/bin/index.mjs)
node build/bin/index.mjs dev
node build/bin/index.mjs start

# Deno — exécution TypeScript native, tâches déclarées dans deno.json
deno task dev
deno task build
deno task start
deno task compile   # génère un binaire autonome (build/bin/raiton)
```

## Commandes principales

- `dev` lance le projet avec hot reloading (HMR)
- `build` génère un artefact exécutable
- `start` exécute l’application sans HMR : TypeScript natif sur Bun/Deno, bundle `.raiton/server/main.mjs` sur Node
- `start --develop` active les comportements de développement ; sur Node, le hot reload n’est pas disponible (utiliser `raiton dev`)

## Onboarding, contrats et diagnostic

```bash
bun raiton new my-api --template api --runtime bun --yes
bun raiton generate resource users
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database --dry-run
bun raiton routes --json
bun raiton inspect --json
bun raiton why GET /api/users/:id
bun raiton doctor --json
bun raiton openapi export --out openapi.json
bun raiton client --out ./sdk
bun raiton contract check --baseline openapi.baseline.json
bun raiton mcp list --json
bun raiton mcp conformance --json
bun raiton mcp serve math --http --port 5711
bun raiton call GET /api/items/:id --param id=42 --json
bun raiton requests --since 5m
bun raiton explain --last --json
bun raiton verify --json
bun raiton mcp debug --stdio
bun raiton docs agents
bun raiton build --json
bun raiton start --json
bun raiton dev --json
```

`dev`, `build` et `start` émettent des événements NDJSON (`starting`,
`ready`, `built`, `spawned`) sur `stdout` lorsque `--json` est utilisé.

Les commandes d'inventaire, de diagnostic et de génération écrivent un
document JSON unique sur `stdout` (logs sur `stderr`) et utilisent des codes de
sortie stables : `0` succès, `1` usage, `2` prérequis manquant, `3` conflit de
fichiers, `4` diagnostic.

## Générateurs ORM

Le CLI génère un kit de persistance pour les ORM courants :

```bash
bun raiton generate orm:prisma source/database
bun raiton generate orm:drizzle source/database
bun raiton generate orm:typeorm source/database
bun raiton generate orm:kysely source/database
bun raiton generate orm:sequelize source/database
```

La cible est un répertoire relatif au projet. Le générateur produit un
provider, un dépôt générique, un service avec `ping()` et transaction, puis un
`index.ts`. Il n'installe pas les dépendances de l'ORM et n'écrase rien sans
`--force`.

Détails et exemples : [orm.md](orm.md).

## Commandes utiles

```bash
bun raiton --help
bun raiton --version
```

Quand vous faites évoluer l’application, gardez l’ordre suivant :
- modifier le code
- lancer `bun raiton dev`
- vérifier le comportement
- lancer `bun raiton build` avant livraison

## Mode dev vs mode prod

Le mode dev utilise le système de HMR embarqué : le builder observe le
répertoire source et recompile les artefacts (contrôleurs, services,
middlewares, sockets, hooks, MCP) sans redémarrer le processus.

Le mode `start` démarre l’application sans HMR :
- sur **Bun** et **Deno**, le bootstrapper TypeScript est importé directement
- sur **Node.js**, l’application est compilée (esbuild) vers `.raiton/server/main.mjs`
  puis exécutée. Chaque artefact conventionnel est aussi compilé dans
  `.raiton/server` (par exemple `controllers/users.controller.mjs`) afin que le
  scan de production puisse le découvrir.
- si le build existe déjà, `start` le réutilise ; s’il manque (ou si un artefact
  n’a pas encore été compilé), il compile à la volée
- si les sources sont plus récentes que le build, `start` avertit : exécuter
  `raiton build` avant `raiton start` pour éviter de servir une version obsolète
- `start` ne reconstruit pas automatiquement un build existant obsolète : il
  avertit puis exécute le build tel quel

## Runtimes

| Runtime | Exécution TS native | Dev (HMR) | Prod (bundle) |
| --- | --- | --- | --- |
| Bun | Oui | `bun raiton dev` | `bun raiton start` |
| Node.js | Non (bundle JS requis) | `node build/bin/index.mjs dev` | `node build/bin/index.mjs start` |
| Deno | Oui | `deno task dev` | `deno task start` / `deno task compile` |

## Avantages

- flux simple et prévisible
- adapté au développement quotidien
- garde la différence claire entre exécution locale et artefact compilé

## Inconvénients

- demande de bien distinguer `dev` et `start`
- le build ajoute une étape supplémentaire avant livraison

---

[← plugins](plugins.md) | [best-practices →](best-practices.md)