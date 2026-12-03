# Domain kits

> **Navigation:** [← vault](vault.md) | [CLI →](cli.md)

A domain kit assembles generic modules (`auth`, `notify`, `storage`, `payments`, `workflow`, …) and adds the domain's model, rules, compliance, seeds, admin and tests. A kit does not fork the modules it uses.

## Declaring a kit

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

The `*.kit.ts` files are discovered by the scan and exposed in `manifest.kits`.

A kit can also be a class:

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

The scaffold creates `source/commerce/commerce.kit.ts`, a README and the `resources/` folder.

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

## Role in the ecosystem

- **Verticals**: commerce, fintech, healthcare, education, logistics, booking, CRM, helpdesk, CMS.
- **Compliance**: each kit declares the targeted frameworks.
- **Admin**: resources can be projected into `@raiton/studio`.
- **Manifest**: kits are exposed in `manifest.kits`.
