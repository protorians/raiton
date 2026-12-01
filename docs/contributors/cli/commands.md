# Commandes CLI

**Fichiers :** `source/commands/`
**Commandes intégrées :** 19 commandes

Toutes les commandes de diagnostic, d'inventaire et de génération supportent
`--json`, un mode non interactif et des codes de sortie stables
(`0` succès, `1` usage, `2` prérequis manquant, `3` conflit de fichiers,
`4` échec de diagnostic). Les erreurs exposent
`{ code, message, hint, docsUrl, location? }`.

`--dry-run` ne crée ni ne modifie aucun fichier : il affiche le plan et
signale les fichiers qui seraient écrasés ; `--force` reste requis pour une
écriture réelle.

> **Navigation :** [← cli/](README.md) | [↑ cli/](README.md) | [hmr.md →](hmr.md)

## `develop` / `dev`

Mode développement avec Hot Module Replacement.

```bash
bun raiton develop
bun raiton dev  # alias
bun raiton dev --json  # événements NDJSON : spawned, starting, ready
```

**Flux d'exécution :**

```typescript
// Ce qu'il se passe :
const builder = new RaitonBuilder(process.cwd(), {
  serve: true,   // Démarre le serveur HTTP
  hmr: true,     // Active le hot reload
})

await builder.prepare()
// → Résout les chemins (source, out, bootstrapper)
// → Active le watcher HMR

await builder.boot()
// → Importe le bootstrapper (main.ts)
// → Crée RaitonThread
// → thread.setup({application})
// → thread.run()
//   → ControllerBuilder.scan()
//   → HTTP Server listen()
//   → Watcher HMR actif
```

**Caractéristiques :**
- Watcher sur le dossier source (récursif)
- Recompilation à chaud des contrôleurs modifiés
- Rechargement des artifacts
- Logs de requêtes en temps réel

```bash
# Exemple de sortie
[HMR] activated
[INFO] Local access: http://localhost:3000/
[INFO] LAN access: http://192.168.1.42:3000/
```

## `build` / `b`

Compile l'application TypeScript.

```bash
bun raiton build
bun raiton b      # alias
bun raiton build --develop   # Mode dev avec debug
bun raiton build --bootstrap # Boot sans compilation (diagnostic du bootstrapper)
bun raiton build --json      # Événements NDJSON : starting, built
```

`--develop` sert l'application (comme `dev`) et émet `ready` au lieu de `built`.

**Flux d'exécution :**

```typescript
const builder = new RaitonBuilder(process.cwd(), {
  serve: false,
  hmr: false,
})

await builder.boot()
// → Importe le bootstrapper
// → Initialise les contrôleurs
// → builder.build(thread)
//   → execSync(`npx tsc -p tsconfig.json --outDir ${out} --noEmit`)
```

**Résultat :**
- Compilation dans `.raiton/server/` (configurable)
- Utilise `tsconfig.json` du projet
- Génère les fichiers `.js` et `.d.ts`

## `start` / `run`

Démarre l'application en production, sans HMR.

```bash
bun raiton start
bun raiton run   # alias
bun raiton start --develop  # Mode développement (sans hot reload sur Node)
bun raiton start --json     # Événements NDJSON : starting, ready
```

En mode `--json`, `stdout` ne contient que les événements NDJSON ; les logs du
framework et des processus enfants passent sur `stderr`.

**Flux d'exécution :**

```ts
const builder = new RaitonBuilder(workdir, {serve: true, hmr: options.develop})
await builder.prepare()
await builder.boot()
```

**Caractéristiques :**
- Pas de HMR (sauf `--develop`)
- `prepare()` n'installe aucun watcher quand `hmr` est faux
- Sur **Bun/Deno** : import direct du bootstrapper TypeScript `source/main.ts`
- Sur **Node.js** :
  - réutilise `.raiton/server/main.mjs` s'il existe
  - compile à la volée si le bundle, le bridge ou un artefact conventionnel manque
  - chaque artefact conventionnel est compilé dans `.raiton/server` pour être
    découvert par le scan de production
  - avertit si les sources sont plus récentes que le build ; exécuter
    `raiton build` avant `raiton start`
- Charge l'artifact bridge automatiquement
- Démarre le scheduler après l'écoute du serveur et marque l'application prête
- `node .raiton/server/main.mjs` **ne démarre pas** l'application : ce fichier
  exporte une fonction `default(thread)`. Utiliser `node build/bin/index.mjs start`
  ou `raiton start`.

## `artifact` / `art`

Inventaire des artifacts détectés.

```bash
bun raiton artifact --dump
bun raiton artifact --dump --json
```

## Onboarding, contrats et inventaire

| Commande | Rôle |
|---|---|
| `new <name>` | Crée un projet (`api`, `minimal`, `mcp-agent`). En terminal, demande le template et le runtime ; `--yes` force les valeurs par défaut ; `--dry-run`, `--force`, `--offline`, `--no-install`. |
| `generate <type> <name>` | Génère `controller`, `service`, `repository`, `dto`, `mcp-tool`, `event`, `subscriber`, `plugin`, `test` ou `resource` dans le `rootDir` configuré. |
| `generate orm:<orm> <directory>` | Génère un kit d'intégration (`provider`, dépôt générique, service, `index.ts`) pour `prisma`, `drizzle`, `typeorm`, `kysely` ou `sequelize` dans un répertoire relatif. |
| `routes [--json]` | Liste les routes montées. |
| `inspect [--json]` | Émet le manifeste versionné (routes, DI, config, env, MCP, sources). |
| `why <method> <path>` | Indique le fichier, la ligne, le décorateur et l'artifact d'une route. |
| `doctor [--json] [--fix]` | Diagnostic actionnable (runtime, config, décorateurs, versions, ports, env). |
| `update [--channel] [--release] [--dry-run]` | Vérifie GitHub Releases, installe la version du canal (`alpha`, `beta`, stable) puis audite la compatibilité. |
| `update check [--channel] [--json]` | Vérifie les releases du canal courant sans installer. |
| `update audit [--json]` | Exécute l'audit de compatibilité (version installée, peers, engines, `doctor`). |
| `openapi export --out` | Exporte le document OpenAPI depuis les routes et contrats. |
| `client --out` | Génère un client TypeScript typé sans `any`. |
| `contract check --baseline` | Détecte les ruptures de contrat (route + champ). |
| `contract snapshot --out` | Écrit une baseline de contrat. |
| `mcp list\|inspect\|test` | Outils MCP en lecture ou invocation ponctuelle. |
| `mcp serve [--stdio\|--http]` | Sert un serveur MCP en stdio (défaut) ou en streamable HTTP. |
| `mcp conformance` | Suite de conformité HTTP + stdio. |
| `docs agents [--check]` | Génère `llms.txt`, `llms-full.txt`, `AGENTS.md`, `CLAUDE.md`, schémas et références. |

> `grafts` a été retiré tant qu'aucune implémentation stable n'est disponible.

## Mises à jour et releases

Le workflow `.github/workflows/publish.yml` crée une release GitHub après chaque
push sur `main`, `beta` ou `alpha` : release stable sur `main`, pré-release sur
`beta` et `alpha`. Le CLI déduit le canal depuis le suffixe de la version
installée (`-alpha.N`, `-beta.N`, sinon stable) et compare cette version aux
releases GitHub.

```bash
bun raiton update check                 # dernier release du canal courant
bun raiton update check --channel main  # forcer le canal stable
bun raiton update --dry-run             # plan d'installation
bun raiton update                       # install + audit
bun raiton update audit --json          # audit seul
```

Un cache local (`~/.cache/raiton/update-check.json`) alimente le rappel passif
affiché sur `stderr`. `RAITON_NO_UPDATE_CHECK=1` le désactive. Après
l'installation, l'audit exécute le `doctor` du CLI fraîchement installé et
retourne le code de sortie `4` en cas d'erreur de compatibilité.

## Commandes personnalisées du projet

Vous pouvez ajouter vos propres commandes en créant des fichiers
`*.command.ts` dans le dossier `.raiton/cli/commands/` de votre projet. Ce
dossier et son contenu **doivent être versionnés** : contrairement au reste de
`.raiton` (sortie de build), ils font partie du code de l'application.

```ts
// .raiton/cli/commands/seed.command.ts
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

`RaitonCommands.harvest()` enregistre les commandes du framework puis celles du
projet. Vous pouvez aussi générer un squelette avec
`raiton generate command seed` (ou `raiton g command seed`).

Le `.gitignore` généré ignore `.raiton/*` mais réintègre explicitement
`.raiton/cli/` :

```gitignore
node_modules
.raiton/*
!.raiton/cli/
build
.env
```

> Si votre projet a été créé avec une ancienne version, remplacez la ligne
> `.raiton` par les deux lignes ci-dessus, sinon vos commandes ne seront pas
> committées. `raiton doctor` signale ce cas et `raiton doctor --fix` le corrige.

Le format historique sous forme d'objet reste accepté pour les commandes sans
logique de classe :

```ts
export default {
  name: "seed",
  description: "Peuple la base de données",
  run: async () => {
    console.log("Seeding...")
  },
}
```

## Extensions CLI fournies par des packages

Le fichier `main.console.ts` à la racine du projet liste les packages installés dans
`node_modules` autorisés à étendre le CLI :

```ts
// main.console.ts
import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/admin-cli"],
})
```

Formes supportées : tableau de noms, tableau de `{name, entry}`, ou objet
`{[nom]: true | "./entrée.ts" | {entry: "./entrée.ts"}}`. La découverte est
volontairement limitée aux packages listés.

Résolution de l’entrée d’un package, dans l’ordre :

1. `entry` explicite du manifeste ;
2. `package.json#raiton.cli` ;
3. `package.json#exports["./cli"]` ;
4. `main.console.ts`, `main.console.mts`, `main.console.js`, etc. à la racine du package.

L’entrée peut exporter :

- un tableau de commandes ;
- un objet `defineCli({commands, setup, register})` ;
- une classe `RaitonCommand` ;
- une fonction `(cli, context) => void` pour personnaliser globalement le CLI.

```ts
// node_modules/@acme/admin-cli/main.console.ts
import {defineCli, RaitonCommand} from "raiton/core"

export default defineCli({
  commands: [AdminCommand],
  setup({cli}) {
    cli.command("admin:info").action(() => console.log("admin ready"))
  },
})
```

Le contexte passé à `setup`/`register` contient `{cli, workdir, appdir,
package}`. Sous Node.js, les entrées TypeScript sont compilées à la volée avec
esbuild, comme les commandes de `.raiton/cli/commands`.

## Scripts npm

```json
{
  "scripts": {
    "dev": "bun run --hot source/bin/index.ts",
    "start": "bun run build/bin/index.mjs",
    "build": "bun build source/bin/index.ts --target=node --format=esm --outfile=build/bin/index.mjs"
  }
}
```

```bash
# Équivalents via npm scripts
npm run dev        # → bun raiton dev
npm run build      # → build via bun bundle
npm run start      # → bun raiton start
```

---

[← cli/](README.md) | [↑ cli/](README.md) | [hmr.md →](hmr.md)
