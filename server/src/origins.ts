/**
 * Exact-origin allow-list. Production is the GitHub Pages host; local dev is
 * any port on localhost / 127.0.0.1. Matching is on the parsed origin/hostname,
 * never a prefix — `startsWith('https://mamrehn.github.io')` would also accept
 * `https://mamrehn.github.io.evil.com`.
 */
const ALLOWED_ORIGINS: ReadonlySet<string> = new Set(['https://mamrehn.github.io']);
const LOCAL_DEV_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

export function isAllowedOrigin(origin: string): boolean {
    // Non-browser clients (and same-origin requests) may omit Origin entirely.
    if (!origin) return true;
    const url = URL.parse(origin);
    return url !== null && (ALLOWED_ORIGINS.has(url.origin) || LOCAL_DEV_HOSTS.has(url.hostname));
}
