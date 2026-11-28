# Contrats d'événements

Un contrat est déclaré une seule fois avec `defineEvent()`. Il porte un nom stable, une version et un schéma TypeBox.

```ts
import {defineEvent, t} from "raiton/contracts"
import type {EventPayload} from "raiton/types"

export const InvoicePaid = defineEvent({
  name: "invoice.paid",
  version: 1,
  description: "Une facture a été payée",
  payload: t.object({
    invoiceId: t.string().uuid(),
    amount: t.number().min(0),
    currency: t.literal("EUR"),
  }),
  metadata: t.object({tenantId: t.optional(t.string())}),
  examples: [{name: "default", payload: {invoiceId: "…", amount: 120, currency: "EUR"}}],
})

export type InvoicePaidPayload = EventPayload<typeof InvoicePaid>
```

## Règles

- `name` suit un identifiant stable `domaine.action` (`user.created`, `invoice.paid`). Un nom ne doit pas être renommé sans migration.
- `version` est un entier `>= 1`. Plusieurs versions du même nom peuvent coexister (`user.created@1`, `user.created@2`).
- Le payload est validé avant publication et avant exécution du handler.
- Un payload invalide produit `EVENT_PAYLOAD_INVALID` avec les chemins de champs fautifs, sans contacter le transport.
- Le routage se base sur `name` et `version`, jamais sur l'identité de l'objet contrat.

## API du contrat

| Membre | Description |
|---|---|
| `name`, `version`, `description` | Identité et documentation |
| `schema`, `metadataSchema` | Schémas TypeBox |
| `examples` | Exemples publiés dans le manifeste |
| `validate(payload)` | Résultat `{success, value, issues}` |
| `create(payload, metadata?)` | Construit une enveloppe sans I/O |
| `parse(envelope)` | Valide une enveloppe et son payload |
| `jsonSchema()` | Schéma JSON pour OpenAPI/AsyncAPI/manifeste |

## Enveloppe

```ts
interface EventEnvelope<T> {
  id: string
  name: string
  version: number
  occurredAt: string
  producer: string
  correlationId?: string
  causationId?: string
  traceparent?: string
  headers: Record<string, string | undefined>
  payload: T
}
```

En-têtes réservés, posés par le framework (ils ne peuvent pas être usurpés par un payload applicatif) :

| En-tête | Rôle |
|---|---|
| `correlation-id` | Corrélation de bout en bout |
| `causation-id` | Identifiant de l'événement parent |
| `traceparent` | Contexte W3C pour les traces |
| `tenant-id` | Isolation multi-tenant optionnelle |
| `content-type` | `application/json` |
| `x-raiton-producer` | Service producteur |
| `x-raiton-schema` | `name@version` |

Les en-têtes applicatifs doivent utiliser un préfixe (`x-<domaine>-…`).

## Manifeste et compatibilité

`raiton inspect --json` publie `events.contracts`, `events.subscribers` et `events.transports`. `raiton events check --baseline <file>` compare les schémas et signale avec le code `4` :

- suppression de champ ;
- changement de type ;
- ajout d'un champ requis ;
- réduction d'énumération ;
- resserrement de contrainte (`minLength`, `maxLength`, `minimum`, `maximum`, `pattern`).

Un champ optionnel ajouté est compatible. Une nouvelle version de contrat doit être déclarée avec `version` plutôt que de modifier silencieusement la précédente.
