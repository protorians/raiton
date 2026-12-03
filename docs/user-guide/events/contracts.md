# Event contracts

A contract is declared once with `defineEvent()`. It carries a stable name, a version and a TypeBox schema.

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

## Rules

- `name` follows a stable `domain.action` identifier (`user.created`, `invoice.paid`). A name must not be renamed without a migration.
- `version` is an integer `>= 1`. Multiple versions of the same name can coexist (`user.created@1`, `user.created@2`).
- The payload is validated before publication and before handler execution.
- An invalid payload produces `EVENT_PAYLOAD_INVALID` with the paths of the faulty fields, without contacting the transport.
- Routing is based on `name` and `version`, never on the identity of the contract object.

## Contract API

| Member | Description |
|---|---|
| `name`, `version`, `description` | Identity and documentation |
| `schema`, `metadataSchema` | TypeBox schemas |
| `examples` | Examples published in the manifest |
| `validate(payload)` | Result `{success, value, issues}` |
| `create(payload, metadata?)` | Builds an envelope without I/O |
| `parse(envelope)` | Validates an envelope and its payload |
| `jsonSchema()` | JSON Schema for OpenAPI/AsyncAPI/manifest |

## Envelope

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

Reserved headers, set by the framework (they cannot be spoofed by an application payload):

| Header | Role |
|---|---|
| `correlation-id` | End-to-end correlation |
| `causation-id` | Identifier of the parent event |
| `traceparent` | W3C context for traces |
| `tenant-id` | Optional multi-tenant isolation |
| `content-type` | `application/json` |
| `x-raiton-producer` | Producer service |
| `x-raiton-schema` | `name@version` |

Application headers must use a prefix (`x-<domain>-…`).

## Manifest and compatibility

`raiton inspect --json` publishes `events.contracts`, `events.subscribers` and `events.transports`. `raiton events check --baseline <file>` compares the schemas and reports with code `4`:

- field removal;
- type change;
- addition of a required field;
- enum reduction;
- constraint tightening (`minLength`, `maxLength`, `minimum`, `maximum`, `pattern`).

An added optional field is compatible. A new contract version must be declared with `version` rather than silently modifying the previous one.
