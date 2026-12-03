# Guide Développeur

Ce dossier décrit comment utiliser Raiton pour créer un serveur d'API.

## Menu

| Chapitre | Description |
|---|---|
| [getting-started.md](getting-started.md) | Démarrer un serveur avec `source/main.ts` et `raiton.config.ts` |
| [config.md](config.md) | Configurer `raiton.config.ts` et la racine du projet |
| [architecture.md](architecture.md) | Structurer le projet par domaine |
| [modules.md](modules.md) | Noyau de modules : capabilities, adapters, cycle de vie |
| [agents.md](agents.md) | Fournisseurs IA, agents, outils, mémoire, guardrails |
| [vault.md](vault.md) | Chiffrement, rotation de clés et crypto-shredding |
| [kits.md](kits.md) | Kits métier, conformité et scaffold |
| [api/README.md](api/README.md) | Déclarer les routes, paramètres et réponses |
| [decorators/README.md](decorators/README.md) | Utiliser les décorateurs de contrôleur, paramètre, injection et OpenAPI |
| [runtime.md](runtime.md) | Choisir et configurer le runtime |
| [env.md](env.md) | Lire les variables d'environnement |
| [encryption.md](encryption.md) | Hasher et vérifier des secrets |
| [injection.md](injection.md) | Injecter des services et séparer la logique métier |
| [orm.md](orm.md) | Générer un kit d'intégration Prisma, Drizzle, TypeORM, Kysely ou Sequelize |
| [artifact-bridge.md](artifact-bridge.md) | Monter des artefacts de packages, fichiers hors convention, middleware et hooks |
| [hooks.md](hooks.md) | Hooks de cycle de vie et hooks d'artefacts (`@Hookable`, `@HookFor`, `@Before`, `@After`, `@Around`, `@OnError`) |
| [middleware.md](middleware.md) | Exécuter des règles transverses sur les requêtes |
| [responses.md](responses.md) | Structurer les réponses et les erreurs |
| [contracts.md](contracts.md) | Contrats schema-first : validation, types, OpenAPI et client |
| [observability.md](observability.md) | Corrélation, métriques, traces et arrêt gracieux |
| [debug.md](debug.md) | Invoquer, expliquer, rejouer et vérifier avec un agent IA |
| [recipes/README.md](recipes/README.md) | Recettes exécutables par fonctionnalité |
| [en/README.md](en/README.md) | English reference |
| [body-parser.md](body-parser.md) | Lire JSON, formulaires et fichiers |
| [security.md](security.md) | Sécurité HTTP, CORS, rate-limit, body-limit |
| [cache.md](cache.md) | ETag (validation) et cache de routes (`@Cache`) |
| [health-check.md](health-check.md) | Endpoint de contrôle et vérifications de santé |
| [https.md](https.md) | HTTPS, certificats et environnements |
| [openapi/README.md](openapi/README.md) | Générer et documenter l'API |
| [sockets.md](sockets.md) | Déclarer et gérer les sockets |
| [mcp.md](mcp.md) | Exposer outils, prompts et ressources via le protocole MCP |
| [scheduler.md](scheduler.md) | Planifier des tâches (cron, intervalle) et gérer des files d’attente |
| [events/README.md](events/README.md) | Événements métier, abonnés, transports, fiabilité et outbox |
| [recipes/authentication.md](recipes/authentication.md) | Authentification Passport : JWT, clé API, session, OAuth2/OIDC, rôles |
| [recipes/graphql.md](recipes/graphql.md) | API GraphQL : schémas TypeBox, resolvers, erreurs, abonnements, limites |
| [recipes/queues.md](recipes/queues.md) | Files de jobs Bull/BullMQ : workers, processors, exploitation |
| [recipes/cqrs.md](recipes/cqrs.md) | CQRS : commandes, requêtes, handlers, pipeline, idempotence |
| [tutorial.md](tutorial.md) | Construire une mini API complète de bout en bout |
| [plugins.md](plugins.md) | Vue d'ensemble des plugins intégrés |
| [types.md](types.md) | Comprendre les types utiles au développeur |
| [cli.md](cli.md) | Flux de développement, build et start |
| [best-practices.md](best-practices.md) | Recommandations d'organisation |

## Parcours recommandé

1. lire [getting-started.md](getting-started.md)
2. lire [config.md](config.md)
3. lire [architecture.md](architecture.md)
4. lire [api/README.md](api/README.md)
5. lire [decorators/README.md](decorators/README.md)
6. lire [runtime.md](runtime.md)
7. lire [env.md](env.md)
8. lire [encryption.md](encryption.md)
9. lire [injection.md](injection.md)
10. lire [orm.md](orm.md)
11. lire [middleware.md](middleware.md)
12. lire [responses.md](responses.md)
13. lire [contracts.md](contracts.md)
14. lire [observability.md](observability.md)
15. lire [body-parser.md](body-parser.md)
16. lire [security.md](security.md)
17. lire [https.md](https.md)
18. lire [openapi/README.md](openapi/README.md)
19. lire [sockets.md](sockets.md)
20. lire [mcp.md](mcp.md)
21. lire [scheduler.md](scheduler.md)
22. lire [events/README.md](events/README.md)
23. lire [health-check.md](health-check.md)
24. lire [types.md](types.md)
25. lire [tutorial.md](tutorial.md)
26. lire [plugins.md](plugins.md)
27. lire [cli.md](cli.md)

## Ce que couvre ce guide

- le bootstrap dans `source/main.ts`
- la configuration du projet via `raiton.config.ts`
- une organisation modulaire par domaine
- les routes, contrôleurs et réponses
- l'injection de services
- les kits d'intégration ORM (Prisma, Drizzle, TypeORM, Kysely, Sequelize)
- les plugins de sécurité et de documentation
- le protocole HTTPS et la gestion des certificats
- les endpoints et vérifications de santé (health-check)
- la planification de tâches et les files d’attente (scheduler)
- le runtime événementiel (contrats, abonnés, transports, outbox)
- le cycle local `dev` / `build` / `start`

> **Navigation :** [← docs/](../README.md) | [← contributeurs](../contributors/README.md)
