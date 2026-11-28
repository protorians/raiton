# Fiabilité des événements

La sémantique par défaut est **at-least-once**. Un handler est considéré réussi uniquement après son retour sans exception ; l'`ack` est alors envoyé. `exactly-once` n'est pas promis : les effets de bord doivent être idempotents ou protégés par le store d'idempotence.

## Retries et backoff

```ts
@EventSubscriber({
  name: "user-events",
  retry: {
    attempts: 5,
    backoff: "exponential",
    baseDelayMs: 200,
    maxDelayMs: 30_000,
    jitter: true,
  },
  timeout: 5_000,
})
```

- `fixed` : `baseDelayMs`
- `linear` : `baseDelayMs * attempt`
- `exponential` : `baseDelayMs * 2^(attempt - 1)`
- `jitter` : délai aléatoire borné par le délai calculé
- plafond : `maxDelayMs`

Un timeout produit un échec traçable et suit le chemin de retry. Le handler reçoit un `AbortSignal` (`ctx.signal`).

## DLQ

```ts
@EventSubscriber({name: "user-events", dlq: true})
// ou une cible nommée
@EventSubscriber({name: "user-events", dlq: "user-events.dlq"})
```

Après épuisement des tentatives, l'enveloppe originale, l'erreur, l'abonné, les tentatives et l'horodatage sont conservés. `dlq: false` abandonne explicitement le message avec une métrique.

```bash
raiton events dlq list
raiton events dlq retry <id> --dry-run
raiton events dlq retry <id>
raiton events dlq purge --subscriber user-events --yes
```

Un rejeu republie avec un **nouvel identifiant d'événement** : le consommateur doit donc être idempotent si l'effet de bord a déjà eu lieu.

## Idempotence

```ts
@EventSubscriber({name: "payments", idempotency: true})
```

La clé par défaut est `event.name:event.id:subscriber`. L'interface est ouverte aux stores SQL :

```ts
interface IdempotencyStoreInterface {
  begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress">
  complete(key: string, ttlMs?: number): Promise<void>
  release(key: string): Promise<void>
}
```

`MemoryIdempotencyStore` sert aux tests et au mono-processus. `RedisIdempotencyStore` utilise `SET NX PX` et le paquet `redis` optionnel.

## Ordre par clé

```ts
@EventSubscriber({name: "account-events", orderingKey: "tenant-id", concurrency: 4})
```

`orderingKey` accepte `"event-id"`, `"correlation-id"`, `"tenant-id"`, un nom d'en-tête personnalisé ou une fonction `(envelope) => string`. Le dispatcher sérialise les messages d'une même clé ; la concurrence reste disponible pour les autres clés. Si le transport ne peut pas garantir l'ordre et que l'option est demandée, la configuration est rejetée avec `EVENT_ORDERING_UNSUPPORTED`.

## Backpressure, concurrence et bail

`concurrency`, `prefetch` et `maxInFlight` sont configurables par abonné et globalement. Le transport ne dépasse pas la capacité configurée. Pour un handler long, `ctx.extendLease(ttlMs)` prolonge le bail lorsque le transport le supporte ; sinon, configurez un timeout inférieur au bail.

## Outbox

```ts
EventBusManager.current.registerOutboxStore(new MemoryOutboxStore())
await bus.publish(InvoicePaid, payload, {outbox: true})
```

Le relais (`events.outbox.enabled`) revendique les entrées, publie, puis marque `sent` ou `failed`. Un crash entre publication et marquage peut produire un doublon, neutralisé par l'idempotence côté consommateur. Le framework fournit l'interface et un store mémoire ; un adaptateur SQL/ORM reste à écrire côté application, dans la même transaction que la donnée métier.

```ts
interface OutboxStoreInterface {
  enqueue(record: OutboxRecord): Promise<void>
  claim(limit: number): Promise<OutboxRecord[]>
  markSent(id: string): Promise<void>
  markFailed(id: string, error: string): Promise<void>
}
```

## Arrêt gracieux

`EventBusManager.stop()` arrête les nouvelles livraisons, ferme les abonnements, draine les handlers en vol jusqu'à `events.shutdown.drainTimeoutMs`, puis déconnecte les transports. `RaitonThread.stop()` appelle ce drain avant le drain HTTP. En mode worker, `SIGINT` et `SIGTERM` déclenchent le même chemin.

## Migration depuis `@Task`

1. Extraire le payload dans un contrat `defineEvent()`.
2. Remplacer `@Task("name", {consume: true})` par `@EventSubscriber()` + `@OnEvent(contract)`.
3. Remplacer `SchedulerManager.current.enqueue("name", payload)` par `EventBus.publish(contract, payload)`.
4. Conserver `@Scheduler` pour les cron et les tâches différées.
5. Activer l'idempotence pour tout effet de bord.
6. Activer la DLQ avant la production.

Aucune migration automatique n'est effectuée : les deux mécanismes coexistent.
