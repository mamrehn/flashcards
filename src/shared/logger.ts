/**
 * Debug output that stays silent in production.
 *
 * `log` only speaks with `localStorage.debug = '1'`, with `?debug=1` in the
 * address, or on a development host. `warn` and `error` always do.
 */

function isDevelopmentHost(hostname: string): boolean {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local');
}

function isDebugEnabled(): boolean {
    try {
        if (localStorage.getItem('debug') === '1') return true;
    } catch {
        // Private mode: there may be no storage.
    }
    try {
        const { searchParams, hostname } = new URL(location.href);
        return searchParams.get('debug') === '1' || isDevelopmentHost(hostname);
    } catch {
        // Outside of a page (unit tests).
        return false;
    }
}

const silence = (): void => undefined;

export const logger = {
    // eslint-disable-next-line no-console -- the one place that may
    log: isDebugEnabled() ? console.log.bind(console) : silence,
    warn: console.warn.bind(console),
    error: console.error.bind(console),
};
