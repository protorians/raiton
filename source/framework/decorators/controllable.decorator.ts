import { getControllerMetadata } from "../../core/controller/metadata.ts";
import { normalizeRouteVersions, parseVersionOptions } from "../../core/controller/versioning.ts";
import { Injectable } from "./injection.decorator.ts";
import { LifetimeEnum } from "@protorians/core";
import type {
    ControllableOptionsInterface,
    ControllerDecoratorCallable,
    ControllerMetaInterface,
    RouteVersionInput,
    VersionOptionsInterface,
} from "../../types/controller.ts";

function applyVersionOptions(
    meta: ControllerMetaInterface,
    options: ControllableOptionsInterface | RouteVersionInput,
): void {
    const parsed = parseVersionOptions(options as VersionOptionsInterface | RouteVersionInput);
    if (parsed.versions.length) {
        meta.versions = normalizeRouteVersions([...(meta.versions ?? []), ...parsed.versions]);
    }
    if (parsed.legacyRedirect !== undefined) meta.legacyRedirect = parsed.legacyRedirect;
    if (parsed.redirects) meta.redirects = { ...meta.redirects, ...parsed.redirects };
}

export function Controllable(
    prefix?: string | ControllableOptionsInterface,
    options?: ControllableOptionsInterface | RouteVersionInput,
) {
    return (target: any) => {
        const name = target.name;
        Injectable(LifetimeEnum.TRANSIENT, name)(target);

        const meta = getControllerMetadata(target.prototype || target);

        if (prefix && typeof prefix === "object") {
            meta.prefix = prefix.prefix ?? "";
            applyVersionOptions(meta, prefix);
            return;
        }

        meta.prefix = prefix ?? "";
        if (options !== undefined) applyVersionOptions(meta, options);
    };
}

export function createControllerDecorator(callable: ControllerDecoratorCallable) {
    return (target: any) => {
        callable(getControllerMetadata(target.prototype || target));
    };
}
