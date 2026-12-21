import { defineModule } from "../../../../../source/framework/modules/index.ts";

export default defineModule({
    name: "notify",
    description: "Notification fixture",
    capabilities: [
        { name: "email", default: true },
        { name: "sms", requires: ["email"] },
    ],
    setup: (context) => {
        context.services.set("notify:ready", true);
    },
});
