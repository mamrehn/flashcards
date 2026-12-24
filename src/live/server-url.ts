/** Set by the build from the environment (scripts/build.ts); '' without one. */
declare const __WS_URL__: string;

declare global {
    /** Set before the page's script runs, by the end-to-end tests. */
    var WS_URL: string | undefined;
}

const PRODUCTION_URL = 'wss://qlash-server.fly.dev';

const isServerUrl = (url: string | undefined): url is string => url?.startsWith('ws') === true;

/** The address of the relay (server/). */
export function serverUrl(): string {
    return [globalThis.WS_URL, __WS_URL__].find((url) => isServerUrl(url)) ?? PRODUCTION_URL;
}
