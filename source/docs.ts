/**
 * Canonical documentation URLs.
 *
 * Public diagnostics must point to the published guide, never to raw Markdown
 * files in the repository: the repository layout is an implementation detail
 * and the published site keeps stable, versioned slugs.
 */
export const DOCS_SITE_URL = "https://protorians.github.io/raiton.docs";
export const DOCS_BASE_URL = `${DOCS_SITE_URL}/en/docs/6.x`;

/**
 * Local guide paths do not always match the published slugs. Keep the mapping
 * explicit so an unknown file falls back to a predictable slug instead of a
 * dead link.
 */
const DOCS_SLUGS: Record<string, string> = {
    "user-guide/README.md": "",
    "user-guide/getting-started.md": "quickstart",
    "user-guide/architecture.md": "project-structure",
    "user-guide/best-practices.md": "contributing",
    "user-guide/config.md": "configuration",
    "user-guide/env.md": "environment",
    "user-guide/api/routes.md": "routing",
    "user-guide/api/README.md": "routing",
    "user-guide/health-check.md": "health-checks",
    "user-guide/events/README.md": "events",
    "user-guide/events/contracts.md": "events",
    "user-guide/events/transports.md": "events-transports",
    "user-guide/events/reliability.md": "events-reliability",
    "user-guide/recipes/README.md": "examples",
    "user-guide/recipes/authentication.md": "authentication",
    "user-guide/recipes/contracts.md": "contracts",
    "user-guide/recipes/cqrs.md": "cqrs",
    "user-guide/recipes/graphql.md": "graphql",
    "user-guide/recipes/queues.md": "queues",
    "user-guide/decorators/README.md": "decorators",
    "user-guide/decorators/controllable.md": "routing",
    "user-guide/decorators/routes.md": "routing",
    "user-guide/decorators/versioning.md": "versioning",
    "user-guide/decorators/event.md": "events",
};

function normalizePath(value: string): string {
    return value
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\.\//, "")
        .replace(/^\/+/, "")
        .replace(/^docs\//, "");
}

function toSlug(value: string): string {
    const normalized = normalizePath(value);
    const mapped = DOCS_SLUGS[normalized];
    if (mapped !== undefined) return mapped;

    return normalized
        .replace(/^user-guide\//, "")
        .replace(/\.md$/, "")
        .split("/")
        .filter(segment => segment && segment.toLowerCase() !== "readme")
        .join("/");
}

/** Resolve a local guide path (for example `user-guide/cli.md`) to its online page. */
export function docsUrl(path = "user-guide/README.md"): string {
    const slug = toSlug(path);
    return slug ? `${DOCS_BASE_URL}/${slug}/` : `${DOCS_BASE_URL}/`;
}
