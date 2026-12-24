/**
 * Lets the app open without a network. Answers come from the cache at once,
 * while a fresh copy is fetched for the next time (stale-while-revalidate).
 */
import { PRECACHED_ASSETS } from './precache.ts';

declare const self: ServiceWorkerGlobalScope;

// The browser keeps one storage per origin, and other projects on the same
// github.io address have caches of their own there: only ours are cleaned up.
const CACHE_PREFIX = 'flashcards-';
const CACHE_NAME = `${CACHE_PREFIX}v14`;

async function precache(): Promise<void> {
    const cache = await caches.open(CACHE_NAME);
    // Past the browser's own cache: a fresh page must not be stored next to a
    // stale script of the previous version.
    await cache.addAll(PRECACHED_ASSETS.map((asset) => new Request(asset, { cache: 'reload' })));
}

async function install(): Promise<void> {
    try {
        await precache();
        await self.skipWaiting();
    } catch (error) {
        console.error('[Service Worker] Installation failed:', error);
        // A half-filled cache must not replace the working one: the browser
        // keeps the old worker and tries again later.
        throw error;
    }
}

async function activate(): Promise<void> {
    const outdated = (await caches.keys()).filter(
        (name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME
    );
    await Promise.all(outdated.map((name) => caches.delete(name)));
    await self.clients.claim();
}

/**
 * Compares by the headers that identify a version. Without them nothing proves
 * a change, and then nobody is told about one.
 */
function hasChanged(cached: Response, fresh: Response): boolean {
    for (const header of ['etag', 'last-modified']) {
        const before = cached.headers.get(header);
        const now = fresh.headers.get(header);
        if (before ?? now) return before !== now;
    }
    return false;
}

async function announceUpdate(): Promise<void> {
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
        client.postMessage({ type: 'UPDATE_AVAILABLE' });
    }
}

/**
 * A deck is fetched as `<deck>.zip?v=<version>`. The versions before it are
 * never asked for again and only fill the storage.
 */
async function dropOlderDeckVersions(cache: Cache, url: URL): Promise<void> {
    if (!url.searchParams.has('v')) return;
    const versions = await cache.keys(url.href, { ignoreSearch: true });
    const older = versions.filter((request) => request.url !== url.href);
    await Promise.all(older.map((request) => cache.delete(request)));
}

async function store(cache: Cache, key: RequestInfo, response: Response): Promise<void> {
    try {
        await cache.put(key, response);
        await dropOlderDeckVersions(cache, new URL(response.url));
    } catch {
        // Storage full, or similar: the answer itself still arrives.
    }
}

/** One request, answered from the cache, the network or both. */
class Answer {
    readonly #request: Request;
    readonly #isPage: boolean;
    /** What still has to happen after the answer was given. */
    #afterwards: Promise<unknown> = Promise.resolve();

    constructor(request: Request) {
        this.#request = request;
        this.#isPage = request.mode === 'navigate';
    }

    /** @param keepAlive - keeps the worker running until the fresh copy is stored */
    async respond(keepAlive: (work: Promise<unknown>) => void): Promise<Response> {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(this.#request, { ignoreSearch: this.#isPage });
        const fresh = this.#fetchFresh(cache, cached);
        keepAlive(this.#finish(fresh));
        return cached ?? fresh;
    }

    async #finish(fresh: Promise<Response>): Promise<void> {
        await fresh;
        await this.#afterwards;
    }

    async #fetchFresh(cache: Cache, cached: Response | undefined): Promise<Response> {
        let response: Response;
        try {
            response = await fetch(this.#request);
        } catch {
            return cached ?? (await this.#offlineAnswer(cache));
        }
        // A partial answer (206) cannot be stored.
        if (response.status === 200) {
            const isNews = cached !== undefined && hasChanged(cached, response);
            this.#afterwards = Promise.all([
                store(cache, this.#cacheKey, response.clone()),
                isNews ? announceUpdate() : undefined,
            ]);
        }
        return response;
    }

    /**
     * Pages are kept without their query (?room=…, ?import=…). It only steers
     * the app, so an invitation also opens offline, and not every room code
     * adds an entry.
     */
    get #cacheKey(): RequestInfo {
        const { origin, pathname } = new URL(this.#request.url);
        return this.#isPage ? `${origin}${pathname}` : this.#request;
    }

    /** The start page is better than the browser's error page. */
    async #offlineAnswer(cache: Cache): Promise<Response> {
        const startPage = this.#isPage ? await cache.match('./index.html') : undefined;
        return startPage ?? Response.error();
    }
}

/**
 * Music is streamed in ranges, which a cached whole file does not answer
 * everywhere (Safari). The browser's own cache takes care of it.
 */
function isOurs({ url, method }: Request): boolean {
    const { origin, pathname } = new URL(url);
    return origin === location.origin && method === 'GET' && !pathname.includes('/audio/');
}

self.addEventListener('install', (event) => {
    event.waitUntil(install());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(activate());
});

self.addEventListener('fetch', (event) => {
    if (!isOurs(event.request)) return;
    const answer = new Answer(event.request);
    event.respondWith(
        answer.respond((work) => {
            event.waitUntil(work);
        })
    );
});

self.addEventListener('message', (event) => {
    if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});
