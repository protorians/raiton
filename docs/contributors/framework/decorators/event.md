# Décorateurs événementiels (contributeurs)

`source/framework/decorators/event.decorator.ts` fournit `@EventSubscriber()` et `@OnEvent()`.

## `@EventSubscriber(options?)`

1. Lit les métadonnées déjà déposées par les décorateurs de méthode sur le prototype.
2. Fusionne les options de classe et valide `concurrency`, `prefetch`, `maxInFlight`, `retries`, `timeout`, `ack`, `retry`, `transport`, `queue`, `group` et l'incompatibilité `broadcast` + `group`.
3. Applique `@Injectable(LifetimeEnum.SINGLETON, name)`.
4. N'enregistre pas l'abonné dans le registre runtime : `compileEventSubscriber()` le fait au scan ou au montage bridge, ce qui évite les faux collisions pendant le HMR.

Un abonné vide n'échoue donc qu'au démarrage (`EVENT_SUBSCRIBER_EMPTY`), pas à l'import.

## `@OnEvent(event, options?)`

- Accepte un `EventDefinition` ou une chaîne `name` / `name@version`.
- Dépose `{eventName, eventVersion?, propertyKey, options, filter?, priority}` sur le prototype.
- Refuse deux décorateurs identiques sur la même méthode et le même événement (`EVENT_HANDLER_DUPLICATE`).
- Les options de méthode priment sur celles de classe ; `retry` est fusionné.

## Métadonnées publiques

```ts
getEventSubscriberMetadata(target)
getEventHandlerMetadata(target)
effectiveHandlerOptions(subscriberOptions, handlerOptions)
registerEventSubscriber(construct, {file, origin, package})
unregisterEventSubscriber(name)
```

## Pipeline d'exécution

1. La classification par suffixe (`*.subscriber.ts`, …) ou par métadonnées (`EVENT_SUBSCRIBER`) monte l'artefact.
2. `compileEventSubscriber()` valide, remplace l'éventuel abonné précédent, résout l'instance via `Injection.resolve()` puis `EventBusManager.registerSubscriber()`.
3. Le dispatcher filtre les handlers par `name`/`version`, applique les middlewares puis exécute les handlers par priorité croissante.
4. `ack` est envoyé après succès ; un échec suit retry → DLQ → `nack`.

## Exports

Les symboles publics sont exportés depuis :

- `raiton/framework` (`EventSubscriber`, `OnEvent`) ;
- `raiton/contracts` (`defineEvent`) ;
- `raiton/types` (`EventDefinition`, `EventContextInterface`, options, transports) ;
- `raiton/core` (`EventBus`, `EventBusManager`, transports, stores) ;
- `raiton/events/testing` (`createEventHarness`) ;
- `raiton/events/middleware` (middlewares prêts à l'emploi).
