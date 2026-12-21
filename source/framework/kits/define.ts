import type { KitDefinition } from "../../types/kit.ts";
import { normalizeKitCapabilities } from "../../core/kits/manager.ts";
import { KitError } from "../../core/kits/errors.ts";

/** Declare a domain kit. */
export function defineKit(kit: KitDefinition): KitDefinition {
    if (!kit?.name?.trim()) {
        throw new KitError("KIT_INVALID", "A kit must have a non-empty name");
    }
    return Object.freeze({
        ...kit,
        capabilities: normalizeKitCapabilities(kit.capabilities),
        requires: [...(kit.requires ?? [])],
        resources: [...(kit.resources ?? [])],
        compliance: [...(kit.compliance ?? [])],
    }) as KitDefinition;
}
