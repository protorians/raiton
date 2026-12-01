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
bun raiton update check --json
bun raiton update
bun raiton update audit --json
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
bun raiton auth strategies --json
bun raiton auth routes --json
bun raiton auth check --json
bun raiton graphql schema --json
bun raiton graphql operations --json
bun raiton graphql check --baseline .raiton/manifest.json --json
bun raiton queue list --json
bun raiton queue counts emails --json
bun raiton queue work --json
bun raiton cqrs list --json
bun raiton cqrs graph --json
bun raiton cqrs check --json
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

## Authentification, GraphQL, files et CQRS

Ces quatre fonctionnalités sont opt-in ; leurs commandes d'inventaire et de
diagnostic fonctionnent comme les autres : `--json`, codes de sortie stables et
secrets jamais imprimés.

```bash
# Authentification Passport
bun raiton auth strategies --json
bun raiton auth routes --json
bun raiton auth check --json

# API GraphQL
bun raiton graphql schema --out schema.graphql --json
bun raiton graphql operations --json
bun raiton graphql check --baseline .raiton/manifest.json --json

# Files de jobs
bun raiton queue list --json
bun raiton queue inspect emails --status failed --json
bun raiton queue counts emails --json
bun raiton queue retry emails <id> --json
bun raiton queue remove emails <id> --yes --json
bun raiton queue pause emails --json
bun raiton queue resume emails --json
bun raiton queue drain emails --yes --json
bun raiton queue work --once --timeout 5000 --json

# CQRS
bun raiton cqrs list --json
bun raiton cqrs graph --json
bun raiton cqrs check --json
```

Les commandes destructives (`remove`, `drain`) exigent `--yes`. Voir les recettes
[authentication](recipes/authentication.md), [graphql](recipes/graphql.md),
[queues](recipes/queues.md) et [cqrs](recipes/cqrs.md).

## Commandes utiles

```bash
bun raiton --help
bun raiton --version
```

## Mode interactif

Dans un terminal (stdin et stdout attachés à un TTY), le CLI complète les
commandes et demande les informations manquantes au lieu d'échouer :

- `raiton new` sans nom propose le nom, le modèle (`api`, `minimal`,
  `mcp-agent`) et le runtime, puis demande si les dépendances doivent être
  installées.
- `raiton generate` sans type propose la liste des artefacts et des
  intégrations ORM, puis demande le nom ou le répertoire cible.
- `raiton call`, `raiton why` et `raiton explain` proposent les routes et les
  requêtes capturées, et demandent les paramètres de chemin manquants.
- `raiton queue <action>` propose la file lorsque son nom est omis.
- `raiton mcp inspect|test|serve|conformance` proposent le serveur, l'outil, le
  transport et les arguments JSON requis.
- Les actions destructives (`queue remove`, `queue drain`, `events dlq purge`,
  `mcp test` d'un outil destructif) demandent une confirmation explicite.
- Les exports (`inspect --out`, `openapi export --out`, `contract snapshot`,
  `graphql schema --out`, générateurs, client, AsyncAPI) demandent confirmation
  avant d'écraser un fichier existant.

Les traitements longs affichent un spinner sur `stderr` (inspection du projet,
appels réseau, génération, diagnostic, vérification MCP, etc.). `raiton verify`
affiche une barre de progression route par route.

L'automatisation reste déterministe : `--json`, `--yes`, `RAITON_NO_INTERACTIVE=1`
ou `CI=true` désactivent toutes les questions. `RAITON_NO_SPINNER=1` désactive
les animations. `--force` continue d'autoriser un écrasement sans confirmation ;
utilisez `--dry-run` pour inspecter le plan avant d'écrire.

## Canaux de release et mises à jour

Chaque branche publie un canal distinct sur GitHub Releases :

| Branche | Canal | Version publiée | GitHub Release |
| --- | --- | --- | --- |
| `main` | stable | `X.Y.Z` | Release stable |
| `beta` | beta | `X.Y.Z-beta.N` | Pré-release |
| `alpha` | alpha | `X.Y.Z-alpha.N` | Pré-release |

Le workflow de publication crée automatiquement la release GitHub après le
push de la branche. Les notes de release reprennent la section courante de
`CHANGELOG.md`.

Le CLI vérifie passivement le canal de la version installée. Quand une release
plus récente existe, un rappel est affiché sur `stderr` (jamais sur `stdout`,
donc `--json` reste exploitable) et la vérification complète se fait en
arrière-plan avec un cache local de 6 heures.

```bash
# Vérifier le canal courant (alpha, beta ou stable)
bun raiton update check

# Vérifier un canal précis sans installer
bun raiton update check --channel beta --json

# Installer la dernière release du canal courant puis auditer le projet
bun raiton update

# Installer une version précise (les pré-releases sont acceptées)
bun raiton update --release 6.17.0-beta.36

# Voir le plan sans modifier le projet
bun raiton update --dry-run

# Auditer la compatibilité sans mise à jour
bun raiton update audit --json
```

Options principales :

- `--channel alpha|beta|main` force le canal (par défaut, il est déduit du
  suffixe de la version installée).
- `--release <version>` cible une release précise.
- `--manager bun|npm|pnpm|yarn|deno` force le gestionnaire de paquets.
- `--dry-run` affiche la release et la commande d'installation sans les exécuter.
- `--yes` accepte un changement potentiellement cassant sans confirmation.
- `--no-audit` saute l'audit de compatibilité après l'installation.
- `--json` émet un document unique sur `stdout`.

Après l'installation, l'audit vérifie la version réellement installée, les
`peerDependencies`, les `engines` du runtime, puis exécute le `doctor` du CLI
fraîchement installé. Les erreurs de compatibilité utilisent le code de sortie
`4`. Pour désactiver le rappel passif ou la vérification réseau :

```bash
RAITON_NO_UPDATE_CHECK=1 bun raiton dev
```

Le cache se trouve dans `~/.cache/raiton/update-check.json` (ou
`$XDG_CACHE_HOME/raiton/update-check.json`). `RAITON_UPDATE_CACHE_FILE` et
`RAITON_UPDATE_API_URL` permettent de le relocaliser ou de pointer vers un
miroir de l'API GitHub.

## Commandes personnalisées

Vous pouvez étendre le CLI avec vos propres commandes, sans quitter votre
projet. Créez un fichier `.raiton/cli/commands/<nom>.command.ts` exportant par
défaut une classe qui étend `RaitonCommand` :

```ts
import {RaitonCommand} from "raiton/core"

export default class SeedCommand extends RaitonCommand {
  public readonly name = "seed"
  public readonly description = "Peuple la base de données"

  public register(): void {
    this.cli
      .command(this.name)
      .description(this.description)
      .action(() => this.run())
  }

  private async run(): Promise<void> {
    console.log("Seeding...")
  }
}
```

La commande est ensuite disponible comme les commandes intégrées :

```bash
bun raiton seed
```

Un squelette peut être généré avec `bun raiton generate command seed`.

Le dossier `.raiton/cli` et son contenu **doivent être versionnés**. Le
`.gitignore` généré pour les nouveaux projets ignore uniquement le reste de
`.raiton` :

```gitignore
node_modules
.raiton/*
!.raiton/cli/
build
.env
```

Si votre `.gitignore` contient encore la ligne `.raiton`, remplacez-la par ces
deux lignes pour que vos commandes soient committées. `raiton doctor` signale
ce cas et `raiton doctor --fix` corrige le fichier automatiquement.

### Extensions fournies par des packages

Un projet peut aussi charger les commandes et personnalisations exposées par
des packages installés dans `node_modules`. La liste est explicite : seuls les
packages déclarés dans `main.console.ts` sont chargés.

```ts
// main.console.ts
import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/admin-cli", "@acme/billing-cli"],
})
```

Formes acceptées pour `packages` :

```ts
export default defineCli({
  packages: {
    "@acme/admin-cli": {entry: "./cli/admin.ts"},
    "@acme/billing-cli": true,
  },
})
```

Chaque package doit exposer une entrée CLI. Raiton résout, dans cet ordre :

1. l’entrée explicite fournie dans `main.console.ts` ;
2. `package.json#raiton.cli` ;
3. l’export `"./cli"` du `package.json` ;
4. `main.console.ts` à la racine du package.

L’entrée du package exporte ses commandes et peut personnaliser le CLI :

```ts
// node_modules/@acme/admin-cli/main.console.ts
import {defineCli, RaitonCommand} from "raiton/core"

export default defineCli({
  commands: [AdminCommand],
  setup({cli, workdir}) {
    cli.command("admin:doctor").action(() => {
      console.log(`Admin CLI ready in ${workdir}`)
    })
  },
})
```

`commands` accepte des classes `RaitonCommand` ou des définitions
`{name, description, run}`. `setup(context)` et `register(cli, context)`
permettent d’ajouter des options, commandes ou hooks globaux. Le contexte
contient `cli`, `workdir`, `appdir` et le nom du package.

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