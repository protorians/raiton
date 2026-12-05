/**
 * Neutral API version.
 *
 * A neutral version is served on the unversioned path (`/users/me`) instead of
 * a prefixed path (`/v2/users/me`). Versioned routes include it by default so
 * existing clients keep working while new versions are introduced.
 */
export const VERSION_NEUTRAL = "neutral" as const;

/** Version used for the automatic legacy redirect (`/v1/...` → neutral). */
export const VERSION_LEGACY = "v1" as const;

export type VersionNeutral = typeof VERSION_NEUTRAL;
