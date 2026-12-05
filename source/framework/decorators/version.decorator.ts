import "reflect-metadata";
import {METADATA_KEYS} from "../constants/decorators.constant.ts";
import {VERSION_NEUTRAL} from "../constants/versioning.constant.ts";
import {getControllerMetadata} from "../../core/controller/metadata.ts";
import {
    normalizeRouteVersions,
    parseVersionDecoratorInputs,
} from "../../core/controller/versioning.ts";
import type {
    RouteVersionDeclarationInterface,
    RouteVersionInput,
    VersionOptionsInterface,
} from "../../types/controller.ts";

type VersionMetadata = Record<string, RouteVersionDeclarationInterface>;

/**
 * Read the version declaration stored on a route method by `@Version()`.
 * The metadata is stored per method so the decorator order relative to
 * `@Get()`/`@Post()` does not matter.
 */
export function getRouteVersionMetadata(
    target: any,
    propertyKey: string | symbol,
): RouteVersionDeclarationInterface | undefined {
    const metadata = Reflect.getOwnMetadata(METADATA_KEYS.ROUTE_VERSION, target) as VersionMetadata | undefined;
    return metadata?.[String(propertyKey)];
}

/** Read only the versions declared on a route method. */
export function getRouteVersions(target: any, propertyKey: string | symbol): string[] {
    return getRouteVersionMetadata(target, propertyKey)?.versions ?? [];
}

function setRouteVersionMetadata(
    target: any,
    propertyKey: string | symbol,
    declaration: RouteVersionDeclarationInterface,
): void {
    const metadata = {
        ...(Reflect.getOwnMetadata(METADATA_KEYS.ROUTE_VERSION, target) as VersionMetadata | undefined),
    };
    metadata[String(propertyKey)] = declaration;
    Reflect.defineMetadata(METADATA_KEYS.ROUTE_VERSION, metadata, target);
}

/**
 * Version a controller or one of its routes.
 *
 * ```ts
 * @Version("v2")
 * @Controllable("/users")
 * export class UsersController {
 *     @Get("/:id")
 *     show() {}
 * }
 * // /users/:id (neutral, default) and /v2/users/:id
 * // /v1/users/:id redirects to /users/:id
 * ```
 *
 * Several versions may be declared at once:
 *
 * ```ts
 * @Version("v2", "v3")
 * @Controllable("/users")
 * export class UsersController {}
 * ```
 *
 * The neutral (unversioned) path is included by default. Disable it with
 * `@Version("v2", { neutral: false })`, or disable the automatic `v1`
 * redirect with `@Version("v2", { legacyRedirect: false })`.
 *
 * Precedence is method-level `@Version` > route decorator option
 * (`@Get(path, { version })`) > controller-level `@Version`.
 */
export function Version(...inputs: (RouteVersionInput | VersionOptionsInterface)[]) {
    const parsed = parseVersionDecoratorInputs(inputs);

    return (target: any, propertyKey?: string | symbol): void => {
        if (propertyKey !== undefined) {
            const existing = getRouteVersionMetadata(target, propertyKey);
            setRouteVersionMetadata(target, propertyKey, {
                ...existing,
                versions: normalizeRouteVersions([...(existing?.versions ?? []), ...parsed.versions]),
                ...(parsed.legacyRedirect !== undefined ? {legacyRedirect: parsed.legacyRedirect} : {}),
                ...(parsed.redirects
                    ? {redirects: {...existing?.redirects, ...parsed.redirects}}
                    : {}),
            });
            return;
        }

        const metadata = getControllerMetadata(target.prototype || target);
        if (parsed.versions.length) {
            metadata.versions = normalizeRouteVersions([...(metadata.versions ?? []), ...parsed.versions]);
        }
        if (parsed.legacyRedirect !== undefined) metadata.legacyRedirect = parsed.legacyRedirect;
        if (parsed.redirects) {
            metadata.redirects = {...metadata.redirects, ...parsed.redirects};
        }
    };
}

/**
 * Redirect one API version to another for a controller or a route.
 *
 * ```ts
 * @VersionRedirect("v1", VERSION_NEUTRAL)
 * @Get("/me")
 * me() {}
 * // GET /v1/users/me → 308 /users/me
 * ```
 *
 * The automatic `v1` → neutral redirect already covers the common migration
 * case; this decorator is useful for custom mappings (`v2` → `v3`, …).
 */
export function VersionRedirect(
    from: RouteVersionInput,
    to: RouteVersionInput = VERSION_NEUTRAL,
) {
    const source = normalizeRouteVersions(from)[0];
    const targetVersion = normalizeRouteVersions(to)[0];

    return (target: any, propertyKey?: string | symbol): void => {
        if (!source || !targetVersion) return;

        if (propertyKey !== undefined) {
            const existing = getRouteVersionMetadata(target, propertyKey);
            setRouteVersionMetadata(target, propertyKey, {
                versions: existing?.versions ?? [],
                ...existing,
                redirects: {...existing?.redirects, [source]: targetVersion},
            });
            return;
        }

        const metadata = getControllerMetadata(target.prototype || target);
        metadata.redirects = {...metadata.redirects, [source]: targetVersion};
    };
}
