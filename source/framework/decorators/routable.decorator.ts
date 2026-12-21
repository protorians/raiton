import { getControllerMetadata } from "../../core/controller/metadata.ts";
import { parseVersionOptions } from "../../core/controller/versioning.ts";
import { HttpMethod } from "../enums/http-method.enum.ts";
import type {
    ControllerMetaInterface,
    RouteDecoratorCallable,
    RouteDecoratorOptions,
    RouteMetaInterface,
    RouteVersionInput,
    VersionOptionsInterface,
} from "../../types/controller.ts";

function stabilizeRoute(meta: ControllerMetaInterface, { path, method, propertyKey }: Partial<RouteMetaInterface>) {
    const existing = meta.routes.find(
        (route) =>
            route.propertyKey === propertyKey ||
            (path !== undefined && method !== undefined && route.path === path && route.method === method),
    );

    if (existing) {
        if (method !== undefined) existing.method = method;
        if (path !== undefined) existing.path = path;
        if (propertyKey !== undefined) existing.propertyKey = propertyKey;
        return existing;
    }

    return {
        ...(method !== undefined ? { method } : {}),
        ...(path !== undefined ? { path } : {}),
        ...(propertyKey !== undefined ? { propertyKey } : {}),
    } as RouteMetaInterface;
}

function parseRouteArguments(
    pathOrOptions?: string | RouteDecoratorOptions,
    options?: RouteDecoratorOptions,
): {
    path: string;
    versions: string[];
    legacyRedirect?: boolean;
    redirects?: Record<string, string>;
} {
    let path = "";
    let resolved = options;

    if (typeof pathOrOptions === "string") {
        path = pathOrOptions;
    } else if (pathOrOptions !== undefined) {
        resolved = pathOrOptions;
    }

    const parsed = parseVersionOptions(resolved as RouteVersionInput | VersionOptionsInterface | undefined);
    return {
        path,
        versions: parsed.versions,
        ...(parsed.legacyRedirect !== undefined ? { legacyRedirect: parsed.legacyRedirect } : {}),
        ...(parsed.redirects ? { redirects: parsed.redirects } : {}),
    };
}

export function createRoutableDecorator(method: HttpMethod) {
    return (pathOrOptions?: string | RouteDecoratorOptions, options?: RouteDecoratorOptions) =>
        (target: any, propertyKey: string) => {
            const { path, versions, legacyRedirect, redirects } = parseRouteArguments(pathOrOptions, options);
            const meta: ControllerMetaInterface = getControllerMetadata(target);
            const route = stabilizeRoute(meta, {
                method,
                path,
                propertyKey,
            });

            if (versions.length) route.versions = versions;
            if (legacyRedirect !== undefined) route.legacyRedirect = legacyRedirect;
            if (redirects) route.redirects = { ...route.redirects, ...redirects };
            if (!meta.routes.includes(route)) meta.routes.push(route);
        };
}

export function createRouteDecorator(callable: RouteDecoratorCallable) {
    return (target: any, propertyKey: string) => {
        const controller: ControllerMetaInterface = getControllerMetadata(target);
        const route: RouteMetaInterface = stabilizeRoute(controller, { propertyKey });
        const index = controller.routes.findIndex((route) => route.propertyKey === propertyKey);

        callable({ controller, route, index });
    };
}

export const Get = createRoutableDecorator(HttpMethod.GET);
export const Post = createRoutableDecorator(HttpMethod.POST);
export const Put = createRoutableDecorator(HttpMethod.PUT);
export const Patch = createRoutableDecorator(HttpMethod.PATCH);
export const Options = createRoutableDecorator(HttpMethod.OPTIONS);
export const Trace = createRoutableDecorator(HttpMethod.TRACE);
export const Delete = createRoutableDecorator(HttpMethod.DELETE);
export const Head = createRoutableDecorator(HttpMethod.HEAD);
