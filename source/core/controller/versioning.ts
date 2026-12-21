import { VERSION_LEGACY, VERSION_NEUTRAL } from "../../framework/constants/versioning.constant.ts";
import { normalizeRoutePath } from "../router/route.ts";
import type {
    ControllerMetaInterface,
    RouteMetaInterface,
    RouteVersionDeclarationInterface,
    RouteVersionInput,
    VersionOptionsInterface,
} from "../../types/controller.ts";

export { VERSION_LEGACY, VERSION_NEUTRAL } from "../../framework/constants/versioning.constant.ts";

export interface ParsedVersionOptions {
    versions: string[];
    neutral: boolean;
    legacyRedirect?: boolean;
    redirects?: Record<string, string>;
}

/**
 * Normalize a version input into a clean, duplicate-free list.
 *
 * Versions are used as the first path segment (`/v1/users`), so leading and
 * trailing slashes are removed and repeated slashes are collapsed. Empty
 * values are ignored. `VERSION_NEUTRAL` is preserved as the unversioned path.
 */
export function normalizeRouteVersions(input?: RouteVersionInput | null): string[] {
    if (input === undefined || input === null) return [];

    const values = Array.isArray(input) ? input : [input];
    const versions: string[] = [];
    const seen = new Set<string>();

    for (const value of values) {
        if (typeof value !== "string" && typeof value !== "number") continue;

        const version = String(value)
            .trim()
            .replace(/\/+/g, "/")
            .replace(/^\/+|\/+$/g, "");

        if (!version || seen.has(version)) continue;

        seen.add(version);
        versions.push(version);
    }

    return versions;
}

/**
 * Add the neutral (unversioned) path to a list of versions.
 *
 * The neutral version is enabled by default: declaring `@Version("v2")`
 * exposes both `/v2/...` and the legacy `/...` path.
 */
export function withNeutralVersion(versions: string[], neutral = true): string[] {
    if (!neutral || !versions.length) return versions;
    if (versions.includes(VERSION_NEUTRAL)) return versions;
    return [...versions, VERSION_NEUTRAL];
}

function isOptions(input: unknown): input is VersionOptionsInterface {
    return Boolean(input) && typeof input === "object" && !Array.isArray(input);
}

function normalizeRedirects(redirects?: Record<string, string>): Record<string, string> | undefined {
    if (!redirects) return undefined;

    const normalized: Record<string, string> = {};
    for (const [from, to] of Object.entries(redirects)) {
        const source = normalizeRouteVersions(from)[0];
        const target = normalizeRouteVersions(to)[0];
        if (source && target) normalized[source] = target;
    }
    return normalized;
}

/**
 * Parse the version-related argument accepted by `@Controllable()` and the
 * HTTP method decorators.
 */
export function parseVersionOptions(
    input?: RouteVersionInput | VersionOptionsInterface,
    neutralDefault = true,
): ParsedVersionOptions {
    if (input === undefined || input === null) {
        return { versions: [], neutral: neutralDefault };
    }

    if (isOptions(input)) {
        const neutral = input.neutral ?? neutralDefault;
        return {
            versions: withNeutralVersion(normalizeRouteVersions(input.version ?? input.versions), neutral),
            neutral,
            ...(input.legacyRedirect !== undefined ? { legacyRedirect: input.legacyRedirect } : {}),
            ...(input.redirects ? { redirects: normalizeRedirects(input.redirects) } : {}),
        };
    }

    return {
        versions: withNeutralVersion(normalizeRouteVersions(input as RouteVersionInput), neutralDefault),
        neutral: neutralDefault,
    };
}

/**
 * Parse the arguments accepted by `@Version()`.
 */
export function parseVersionDecoratorInputs(
    inputs: (RouteVersionInput | VersionOptionsInterface)[],
): ParsedVersionOptions {
    const versions: string[] = [];
    let neutral = true;
    let legacyRedirect: boolean | undefined;
    let redirects: Record<string, string> | undefined;

    for (const input of inputs) {
        if (isOptions(input)) {
            versions.push(...normalizeRouteVersions(input.version ?? input.versions));
            if (input.neutral !== undefined) neutral = input.neutral;
            if (input.legacyRedirect !== undefined) legacyRedirect = input.legacyRedirect;
            if (input.redirects) redirects = { ...redirects, ...normalizeRedirects(input.redirects) };
        } else {
            versions.push(...normalizeRouteVersions(input as RouteVersionInput));
        }
    }

    return {
        versions: withNeutralVersion(normalizeRouteVersions(versions), neutral),
        neutral,
        ...(legacyRedirect !== undefined ? { legacyRedirect } : {}),
        ...(redirects ? { redirects } : {}),
    };
}

/**
 * Resolve the effective versions for a route:
 *
 * 1. a version declared on the method (`@Version`)
 * 2. a version passed to the route decorator (`@Get(path, { version })`)
 * 3. the controller-level version (`@Version` on the class / `@Controllable`)
 *
 * An empty array means the route stays unversioned.
 */
export function resolveRouteVersions(
    controller: ControllerMetaInterface,
    route: RouteMetaInterface,
    method?: RouteVersionDeclarationInterface,
): string[] {
    if (method?.versions?.length) return method.versions;
    if (route.versions?.length) return route.versions;
    return normalizeRouteVersions(controller.versions);
}

/**
 * Resolve whether a versioned route also receives the legacy `v1` redirect.
 */
export function resolveLegacyRedirect(
    controller: ControllerMetaInterface,
    route: RouteMetaInterface,
    method?: RouteVersionDeclarationInterface,
): boolean {
    return (method?.legacyRedirect ?? route.legacyRedirect ?? controller.legacyRedirect) !== false;
}

/**
 * Resolve all explicit version redirects for a route.
 */
export function resolveRouteRedirects(
    controller: ControllerMetaInterface,
    route: RouteMetaInterface,
    method?: RouteVersionDeclarationInterface,
): Record<string, string> {
    return (
        normalizeRedirects({
            ...(controller.redirects ?? {}),
            ...(route.redirects ?? {}),
            ...(method?.redirects ?? {}),
        }) ?? {}
    );
}

/**
 * Build the list of route declarations to register for a controller route.
 * One entry is returned per effective version, or a single unversioned entry.
 */
export function routeVersionPlan(versions: string[]): (string | undefined)[] {
    return versions.length
        ? versions.map((version) => (version === VERSION_NEUTRAL ? undefined : version))
        : [undefined];
}

/**
 * Automatic redirects generated for a versioned route.
 *
 * When neutral is enabled and `v1` is not explicitly declared, `/v1/...`
 * redirects to the unversioned path. This keeps the historical `v1` URL
 * working while the neutral URL becomes the canonical legacy endpoint.
 */
export function automaticVersionRedirects(versions: string[], legacyRedirect: boolean): Record<string, string> {
    if (!legacyRedirect) return {};
    if (!versions.includes(VERSION_NEUTRAL)) return {};
    if (!versions.some((version) => version !== VERSION_NEUTRAL)) return {};
    if (versions.includes(VERSION_LEGACY)) return {};
    return { [VERSION_LEGACY]: VERSION_NEUTRAL };
}

/**
 * Build the router path for a version. Neutral versions produce the
 * unversioned path.
 */
export function versionedRoutePath(path: string, version?: string): string {
    if (!version || version === VERSION_NEUTRAL) return normalizeRoutePath(path);
    return normalizeRoutePath(`/${version}/${path.replace(/^\/+/, "")}`);
}
