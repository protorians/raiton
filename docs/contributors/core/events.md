# Runtime événementiel (contributeurs)

Le runtime vit dans `source/core/events/`. Il est opt-in, distinct du scheduler et sans dépendance broker obligatoire.

## Vue des fichiers

| Fichier | Rôle |
|---|---|
| `registry.ts` | Registre global des contrats (`name@version`) et métadonnées de source |
| `metadata.ts` | Métadonnées d'abonné, validation, registre global |
| `builder.ts` | `compileEventSubscriber`, découverte des contrats |
| `bus.ts` | Façade injectable `EventBus` |
| `manager.ts` | Transports, abonnements, cycle de vie, catalogue, santé |
| `dispatcher.ts` | Validation, middlewares, retries, idempotence, ordre, ack/nack, DLQ |
| `context.ts` | Enveloppe, corrélation, taille, `EventContext` |
| `pipeline.ts` | Pipeline de middlewares déterministe |
| `retry.ts` | Politiques et backoff (horloge injectable pour les tests) |
| `idempotency.ts` | Stores mémoire et Redis |
| `dlq.ts` | DLQ mémoire bornée et globale |
| `outbox.ts` | Store mémoire, relais |
| `correlation.ts` | `AsyncLocalStorage` HTTP → événement → descendant |
| `health.ts` | Check `/health` |
| `transports/*` | Interface, mémoire, queue, Redis Streams, RabbitMQ |

## Cycle de vie

```text
RaitonThread.run()
  ├─ BridgeLoader.load()
  ├─ ControllerBuilder.scan()
  │    ├─ import des contrats *.event.ts
  │    ├─ compileEventSubscriber()
  │    └─ discovery des contrats
  ├─ BridgeLoader.mount()
  ├─ EventBusManager.start()
  ├─ runtimeServer.listen()
  └─ Readiness.markReady()
```

En introspection (`serve: false`, `events` non demandé), `EventBusManager.start()` n'est pas appelé : aucun broker n'est contacté. En mode worker (`serve: false, events: true`), les consommateurs maintiennent le processus vivant et les signaux sont enregistrés.

`RaitonThread.stop()` appelle `EventBusManager.stop()` avant le drain HTTP, puis arrête le scheduler et la DI.

## Scan, bridge et HMR

- `source/framework/artifacts.ts` ajoute `hmr:event` et `hmr:event-contract`. Le suffixe `event` a été retiré de `hmr:hook` : `*.event.ts` est un contrat.
- `ArtifactKind` inclut `"event"` ; `classifyConstruct()` teste `EVENT_SUBSCRIBER` avant `CONTAINER`.
- `mountArtifact(kind: "event")` appelle `compileEventSubscriber`.
- `BridgeLoader.unmountArtifact` ferme l'abonnement et invalide la DI.
- `Artifacts.reloadEvent` recompile l'abonné ; `reloadEventContract` met à jour le registre et invalide le manifeste via le watcher.

## Métadonnées

Les clés sont `Symbol.for` pour rester lisibles entre copies du framework et packages compilés séparément :

```ts
EVENT_CONTRACT: Symbol.for("raiton:event:contract")
EVENT_SUBSCRIBER: Symbol.for("raiton:event:subscriber")
EVENT_HANDLERS: Symbol.for("raiton:event:handlers")
```

Les registres (contrats, abonnés, DLQ) sont également stockés sur `globalThis` sous des symboles, afin qu'un package et l'application hôte partagent le même état.

## Tests

```bash
bun test tests/events.test.ts
bun test tests/events-discovery.test.ts
bun test tests/events-transports.test.ts
bun test tests/events-reliability.test.ts
bun test tests/events-multiruntime.test.ts
bun run bench:events --check
```

Les tests de parité exécutent le même scénario sur Bun, Node.js et Deno ; un runtime absent est ignoré localement, la CI installe les trois. Les tests Redis/RabbitMQ sont conditionnels : `RAITON_TEST_REDIS_URL` et `RAITON_TEST_AMQP_URL`, avec les paquets optionnels `redis` et `amqplib` installés. Sans ces variables, ils sont explicitement ignorés.

## Garde-fous

- Aucun import statique de `redis`, `amqplib` ou d'un autre broker.
- Le chemin « désactivé » ne doit instancier aucun transport ni abonnement.
- Le payload n'est jamais journalisé par défaut ; les erreurs exposent code, champ et action.
- Le bus interne `@protorians/events-bus` reste réservé aux erreurs serveur.
- Aucun export public existant n'est supprimé.
