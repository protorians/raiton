import { defineKit } from "../../../../../source/framework/kits/index.ts";

export default defineKit({
    name: "commerce",
    description: "Commerce fixture",
    requires: ["notify"],
    capabilities: [
        { name: "catalog", default: true },
        { name: "checkout", requires: ["catalog"], default: true },
    ],
    resources: [
        { name: "Product", kind: "entity" },
        { name: "CheckoutWorkflow", kind: "workflow" },
    ],
    compliance: ["PCI-DSS"],
});
