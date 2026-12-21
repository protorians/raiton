import type { RequestContext } from "../context.ts";

export interface RouteRedirectDescriptor {
    /** Version that is redirected (for example `v1`). */
    from: string;
    /** Target version (`neutral` for the unversioned path). */
    to: string;
    /** Absolute path sent in the `Location` header. */
    location: string;
    /** Redirect status code. */
    status: number;
}

/**
 * Create a method-preserving redirect handler.
 *
 * `308` is the default so `POST`, `PUT` and `PATCH` clients keep their method
 * and body when moving between API versions. Query parameters are forwarded.
 */
export function createRouteRedirectHandler(location: string, status = 308) {
    const handler = async (context: RequestContext) => {
        const url = String(context.req?.url ?? "");
        const queryIndex = url.indexOf("?");
        const search = queryIndex >= 0 ? url.slice(queryIndex) : "";

        context.reply.status(status);
        context.reply.header("Location", `${location}${search}`);
        return "";
    };

    (handler as any)._raitonRedirect = { location, status };
    return handler;
}
