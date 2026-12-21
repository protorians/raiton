import type { AuthChallenge, AuthCredential, AuthRequestContext } from "../../types/auth.ts";

/**
 * Passport-compatible request adaptation (spec 006 FR-001, FR-005).
 *
 * The framework never exposes an Express request. Strategies receive the
 * framework `RequestContext` and call these extractors instead.
 */
export interface PassportExtractionOptions {
    header?: string;
    scheme?: string;
    cookie?: string;
    query?: string;
    allowQuery?: boolean;
    allowCookie?: boolean;
}

export function readHeader(context: AuthRequestContext, name: string): string | undefined {
    const headers: any = context.req?.headers;
    if (!headers) return undefined;
    try {
        if (typeof headers.get === "function") {
            const value = headers.get(name);
            return value === null ? undefined : String(value);
        }
    } catch {
        // Fall through to plain object access.
    }
    const lower = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
        if (String(key).toLowerCase() === lower) {
            return Array.isArray(value) ? String(value[0]) : String(value);
        }
    }
    return undefined;
}

export function readCookie(context: AuthRequestContext, name: string): string | undefined {
    const header = readHeader(context, "cookie");
    if (!header) return undefined;
    for (const part of header.split(";")) {
        const index = part.indexOf("=");
        if (index === -1) continue;
        const key = part.slice(0, index).trim();
        if (key !== name) continue;
        const raw = part.slice(index + 1).trim();
        try {
            return decodeURIComponent(raw);
        } catch {
            return raw;
        }
    }
    return undefined;
}

export function readQuery(context: AuthRequestContext, name: string): string | undefined {
    const direct = context.req?.query?.[name];
    if (direct !== undefined && direct !== null) {
        return Array.isArray(direct) ? String(direct[0]) : String(direct);
    }
    const url =
        context.state?.url instanceof URL
            ? context.state.url
            : (() => {
                  try {
                      return new URL(context.req?.url ?? "/", "http://localhost");
                  } catch {
                      return undefined;
                  }
              })();
    const value = url?.searchParams?.get(name);
    return value === null ? undefined : (value ?? undefined);
}

export function extractBearer(context: AuthRequestContext, header = "authorization"): AuthCredential | undefined {
    const value = readHeader(context, header);
    if (!value) return undefined;
    const match = value.match(/^([!#$%&'*+.^_`|~0-9A-Za-z-]+)\s+(.+)$/);
    if (!match) {
        // A bare token is accepted only by the `bearer`/`header` extractor and is
        // still validated by the strategy.
        return { kind: "header", token: value.trim(), scheme: "Bearer", source: header };
    }
    const scheme = match[1];
    const token = match[2].trim();
    if (scheme.toLowerCase() === "bearer") {
        return { kind: "bearer", token, scheme, source: header };
    }
    return { kind: "header", token, scheme, source: header };
}

export function extractCookie(context: AuthRequestContext, name: string): AuthCredential | undefined {
    const token = readCookie(context, name);
    return token === undefined ? undefined : { kind: "cookie", token, source: name };
}

export function extractQuery(context: AuthRequestContext, name: string): AuthCredential | undefined {
    const token = readQuery(context, name);
    return token === undefined ? undefined : { kind: "query", token, source: name };
}

export function extractCustomHeader(context: AuthRequestContext, name: string): AuthCredential | undefined {
    const token = readHeader(context, name);
    return token === undefined ? undefined : { kind: "header", token, source: name };
}

/**
 * Build the challenge header. Multiple strategies produce a comma-separated
 * list in declaration order, as recommended by RFC 7235.
 */
export function formatChallenge(
    challenges: Array<string | AuthChallenge | undefined>,
    fallback: string = "Bearer",
): string {
    const values = challenges
        .map((challenge) => {
            if (!challenge) return undefined;
            if (typeof challenge === "string") return challenge;
            const parts = [challenge.scheme];
            const parameters = { ...(challenge.parameters ?? {}) };
            if (challenge.realm) parameters.realm = challenge.realm;
            if (challenge.error) parameters.error = challenge.error;
            if (challenge.description) parameters.error_description = challenge.description;
            for (const [key, value] of Object.entries(parameters)) {
                parts.push(`${key}="${String(value).replace(/"/g, '\\"')}"`);
            }
            return parts.join(" ");
        })
        .filter((value): value is string => Boolean(value));

    const unique = [...new Set(values)];
    return unique.length ? unique.join(", ") : fallback;
}

/**
 * Wrap a Passport-style `verify` callback (`done(err, user, info)`) so that a
 * late or repeated `done` call is ignored. Strategies that call `done` twice
 * must not resolve the authentication decision twice (FR-002 edge case).
 */
export function onceDone<T>(
    handler: (done: (error: any, user?: T, info?: any) => void) => void | Promise<void>,
): Promise<{ error?: any; user?: T; info?: any; called: boolean }> {
    return new Promise((resolve) => {
        let settled = false;
        const done = (error: any, user?: T, info?: any) => {
            if (settled) return;
            settled = true;
            resolve({ error, user, info, called: true });
        };
        try {
            const result = handler(done);
            if (result && typeof (result as any).then === "function") {
                (result as Promise<void>).catch((error) => done(error));
            }
        } catch (error) {
            done(error);
        }
    });
}
