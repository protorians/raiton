# Kits métier

> **Navigation :** [← vault](vault.md) | [CLI →](cli.md)

Un kit métier assemble des modules génériques (`auth`, `notify`, `storage`, `payments`, `workflow`, …) et ajoute le modèle, les règles, la conformité, les seeds, l'admin et les tests du domaine. Un kit ne forke pas les modules qu'il utilise.

## Déclarer un kit

```ts
import {defineKit} from "raiton/framework"

export default defineKit({
  name: "commerce",
  version: "0.1.0",
  requires: ["auth", "notify", "storage", "payments", "search"],
  capabilities: [
    {name: "catalog", default: true},
    {name: "checkout", requires: ["catalog"], default: true},
    {name: "subscriptions", default: false},
  ],
  resources: [
    {name: "Product", kind: "entity"},
    {name: "Order", kind: "entity"},
    {name: "CheckoutWorkflow", kind: "workflow"},
  ],
  compliance: ["PCI-DSS"],
})
```

Les fichiers `*.kit.ts` sont découverts par le scan et exposés dans `manifest.kits`.

Un kit peut aussi être une classe :

```ts
import {Kit} from "raiton/framework"

@Kit({name: "healthcare", requires: ["auth", "notify", "storage"], compliance: ["HIPAA"]})
export class HealthcareKit {
  setup(context) {}
}
```

## Scaffold

```bash
bun raiton kit new commerce --dry-run
bun raiton kit new commerce
```

Le scaffold crée `source/commerce/commerce.kit.ts`, un README et le dossier `resources/`.

## Configuration

```ts
// raiton.config.ts
export default {
  kits: {
    enabled: true,
    install: ["commerce"],
    kits: {
      commerce: {capabilities: ["catalog", "checkout"]},
    },
  },
}
```

## Rôle dans l'écosystème

- **Verticales** : commerce, fintech, santé, éducation, logistique, booking, CRM, helpdesk, CMS.
- **Compliance** : chaque kit déclare les frameworks visés.
- **Admin** : les ressources peuvent être projetées dans `@raiton/studio`.
- **Manifeste** : les kits sont exposés dans `manifest.kits`.
