# Documentation

Le dossier `docs/` est séparé en deux parcours :

- [contributors/](contributors/README.md) pour la documentation dédiée aux contributeurs
- [user-guide/](user-guide/README.md) pour la documentation dédiée aux développeurs qui créent leur serveur d'API

## Navigation

| Section | Description |
|---------|-------------|
| [contributors/](contributors/README.md) | Architecture interne, noyau, runtime, décorateurs, plugins, CLI, types |
| [user-guide/](user-guide/README.md) | Démarrage, architecture d’un projet, API, injection, workflow |
| [user-guide/en/](user-guide/en/README.md) | English reference for the same contract |
| [user-guide/recipes/](user-guide/recipes/README.md) | Executable recipes for each feature |
| [llms.txt](llms.txt) | Compact index for AI agents |
| [llms-full.txt](llms-full.txt) | Full concatenated reference for AI agents |
| [AGENTS.md](AGENTS.md) | Deterministic conventions and known traps |

## Fonctionnalités opt-in

| Fonctionnalité | Guide | Recette |
|---|---|---|
| Authentification Passport | [recipes/authentication.md](user-guide/recipes/authentication.md) | `raiton auth check --json` |
| API GraphQL | [recipes/graphql.md](user-guide/recipes/graphql.md) | `raiton graphql schema --json` |
| Files Bull/BullMQ | [recipes/queues.md](user-guide/recipes/queues.md) | `raiton queue list --json` |
| CQRS | [recipes/cqrs.md](user-guide/recipes/cqrs.md) | `raiton cqrs list --json` |
