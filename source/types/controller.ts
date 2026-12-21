import { HttpMethod, Parametrable } from "../framework/enums/index.ts";
import { ContextInterface } from "./core.ts";
import { MiddlewareCallable, MiddlewareType } from "./middleware.ts";

/**
 * Version(s) accepted by the versioning decorators.
 *
 * A single value declares one version (`"v1"`, `1`, `"/v1"` are equivalent),
 * while an array exposes the same route under several versions at once.
 *
 * `VERSION_NEUTRAL` (`"neutral"`) represents the unversioned path
 * (`/users`) and is added automatically when a route is versioned.
 */
export type RouteVersionInput = string | number | readonly (string | number)[];

/**
 * Options accepted by the HTTP method decorators (`@Get`, `@Post`, …).
 */
export interface RouteOptionsInterface {
    /** Version(s) for this specific route. Overrides the controller version. */
    version?: RouteVersionInput;
    /** Alias of `version`. */
    versions?: RouteVersionInput;
    /**
     * Include the neutral (unversioned) path.
     * @default true
     */
    neutral?: boolean;
    /**
     * Register `v1` as a redirect to the neutral path when `v1` is not
     * explicitly declared.
     * @default true
     */
    legacyRedirect?: boolean;
    /** Additional version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
}

/** Second argument accepted by the HTTP method decorators. */
export type RouteDecoratorOptions = RouteVersionInput | RouteOptionsInterface;

/**
 * Options accepted by `@Controllable()`.
 */
export interface ControllableOptionsInterface {
    /** Route prefix shared by every route of the controller. */
    prefix?: string;
    /** Default version(s) applied to routes without a route-level version. */
    version?: RouteVersionInput;
    /** Alias of `version`. */
    versions?: RouteVersionInput;
    /**
     * Include the neutral (unversioned) path.
     * @default true
     */
    neutral?: boolean;
    /**
     * Register `v1` as a redirect to the neutral path when `v1` is not
     * explicitly declared.
     * @default true
     */
    legacyRedirect?: boolean;
    /** Additional version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
}

/**
 * Options accepted by `@Version()`.
 */
export interface VersionOptionsInterface {
    /** Version(s) to declare. */
    version?: RouteVersionInput;
    /** Alias of `version`. */
    versions?: RouteVersionInput;
    /**
     * Include the neutral (unversioned) path.
     * @default true
     */
    neutral?: boolean;
    /**
     * Register `v1` as a redirect to the neutral path when `v1` is not
     * explicitly declared.
     * @default true
     */
    legacyRedirect?: boolean;
    /** Additional version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
}

export interface ControllerMetaInterface {
    prefix?: string;
    /** Default normalized versions inherited by the controller routes. */
    versions?: string[];
    /** Whether the legacy `v1` redirect is enabled. */
    legacyRedirect?: boolean;
    /** Controller-level version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
    routes: RouteMetaInterface[];
    middlewares: Record<string, MiddlewareCallable[]>;
}

export type ControllerDecoratorCallable = (metadata: ControllerMetaInterface) => void;

export interface RouteMetaInterface {
    method: HttpMethod;
    path: string;
    propertyKey: string;
    /** Normalized versions declared by a route decorator. */
    versions?: string[];
    /** Whether the legacy `v1` redirect is enabled for this route. */
    legacyRedirect?: boolean;
    /** Route-level version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
}

/**
 * Metadata stored for a route method by `@Version()` / `@VersionRedirect()`.
 */
export interface RouteVersionDeclarationInterface {
    versions: string[];
    /** Whether the legacy `v1` redirect is enabled for this method. */
    legacyRedirect?: boolean;
    /** Method-level version redirects (`from` → `to`). */
    redirects?: Record<string, string>;
}

export interface ParamMetaInterface {
    index: number;
    type: Parametrable;
    key?: string;
    callable?: (ctx: ContextInterface) => any;
    metatype?: any;
}

export interface RouteDecoratorParametersInterface {
    controller: ControllerMetaInterface;
    route: RouteMetaInterface;
    index: number;
}

export type RouteDecoratorCallable = (parameters: RouteDecoratorParametersInterface) => void;
