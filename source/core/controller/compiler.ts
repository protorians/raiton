import {ApplicationInterface} from "../../types/application.ts";
import {getControllerMetadata} from "./metadata.ts";
import {createHandler} from "../router/handler.ts";
import {Injection} from "../injection/index.ts";
import {ControllerMetaInterface} from "../../types/index.ts";
import {ControllerRouteTracker, type RouteOrigin} from "./tracker.ts";
import {CacheManager} from "../../framework/cache/cache.ts";
import {getRouteVersionMetadata} from "../../framework/decorators/version.decorator.ts";
import {
    automaticVersionRedirects,
    resolveLegacyRedirect,
    resolveRouteRedirects,
    resolveRouteVersions,
    routeVersionPlan,
    versionedRoutePath,
} from "./versioning.ts";
import {VERSION_NEUTRAL} from "../../framework/constants/versioning.constant.ts";
import {createRouteRedirectHandler} from "../router/redirect.ts";

function joinAppPrefix(prefix: string | undefined, path: string): string {
    const base = (prefix ?? "").trim().replace(/^\/+|\/+$/g, "");
    const normalized = path.startsWith("/") ? path : `/${path}`;
    return `${base ? `/${base}` : ""}${normalized}` || "/";
}

export interface CompileControllerOptions {
    /** Route ownership. Bridge routes are tracked separately from scan routes. */
    origin?: RouteOrigin
    /** Optional tracker key, used by the bridge to isolate same-name controllers. */
    trackerKey?: string
}

export function compileController(
    ControllerClass: any,
    app: ApplicationInterface,
    options: CompileControllerOptions = {},
) {
    const instance: any = Injection.resolve<typeof ControllerClass>(ControllerClass)
    const metadata: ControllerMetaInterface = getControllerMetadata(ControllerClass.prototype)
    const name = ControllerClass.name
    const origin = options.origin ?? "scan"

    const rootScope = (app as any).root
    if (rootScope?.router) {
        ControllerRouteTracker.removeRoutes(name, rootScope.router, origin, options.trackerKey)
    }

    const routes: any[] = []
    for (const route of metadata.routes) {
        // HMR: a modified handler must never be served from the previous
        // @Cache entry.
        CacheManager.invalidateRoute(`${metadata.prefix ?? ''}${route.path}`)
        const handler = createHandler(instance, route, metadata)
        const path = `${metadata.prefix ?? ''}${route.path}`
        const methodVersion = getRouteVersionMetadata(ControllerClass.prototype, route.propertyKey)
        const versions = resolveRouteVersions(metadata, route, methodVersion)
        const legacyRedirect = resolveLegacyRedirect(metadata, route, methodVersion)
        const redirects = {
            ...automaticVersionRedirects(versions, legacyRedirect),
            ...resolveRouteRedirects(metadata, route, methodVersion),
        }
        // `Application.route()` intentionally returns `this` for chaining, so
        // use the router directly to track the actual Route (HMR needs to
        // remove it by identity). A versioned route is registered once per
        // declared version, including the neutral (unversioned) path.
        for (const version of routeVersionPlan(versions)) {
            const registered = rootScope?.router
                ? rootScope.router.add(route.method as any, path, handler, version)
                : app.route(route.method as any, path, handler, version)
            routes.push(registered)
        }

        // Version aliases that redirect to another version of the same route.
        // An explicitly registered version always wins over a redirect.
        for (const [from, to] of Object.entries(redirects)) {
            if (versions.includes(from)) continue;

            const location = joinAppPrefix(app.config.prefix, versionedRoutePath(path, to))
            const redirectHandler = createRouteRedirectHandler(location)
            ;(redirectHandler as any)._raitonRedirect = {
                from,
                to,
                location,
                status: 308,
            }
            const registered = rootScope?.router
                ? rootScope.router.add(
                    route.method as any,
                    path,
                    redirectHandler,
                    from === VERSION_NEUTRAL ? undefined : from,
                )
                : app.route(
                    route.method as any,
                    path,
                    redirectHandler,
                    from === VERSION_NEUTRAL ? undefined : from,
                )
            routes.push(registered)
        }
    }

    ControllerRouteTracker.setRoutes(name, routes, origin, options.trackerKey)
    return instance;
}
