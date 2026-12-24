/** Opening a socket to the relay, which may still be asleep. */
import { logger } from '../shared/logger.ts';

const TIMEOUT_MS = 10_000;
const MAX_TRIES = 3;
const PAUSE_MS = 2000;

/** One try: resolves with the open socket, rejects on an error or after 10 s. */
function openSocket(url: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(url);
        const listening = new AbortController();
        const { signal } = listening;
        const settle = (): void => {
            listening.abort();
            clearTimeout(timeout);
        };
        const timeout = setTimeout(() => {
            settle();
            socket.close();
            reject(new Error('timed out'));
        }, TIMEOUT_MS);
        socket.addEventListener(
            'open',
            () => {
                settle();
                resolve(socket);
            },
            { signal }
        );
        socket.addEventListener(
            'error',
            () => {
                settle();
                reject(new Error('failed'));
            },
            { signal }
        );
    });
}

/** Opens a socket; tries again a few times, because Fly.io starts the relay on demand. */
export async function connectWithRetry(url: string): Promise<WebSocket> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await openSocket(url);
        } catch (error) {
            if (attempt >= MAX_TRIES) throw error;
            logger.log(`WebSocket attempt ${attempt} did not work, trying again:`, error);
            await new Promise((resolve) => {
                setTimeout(resolve, PAUSE_MS * attempt);
            });
        }
    }
}

/** In ms: the pause after the first, second, … attempt; then the last one. */
const BACKOFF_MS = [1000, 2000, 4000] as const;
const MAX_BACKOFF_MS = 10_000;

/**
 * How long to wait before the next attempt. A short dropout (phone screen off,
 * Wi-Fi hiccup) recovers on the first one, a lasting one is asked less often.
 * ±25 % jitter keeps a whole class that lost its Wi-Fi from coming back in the
 * same moment.
 * @param attempt - counted from 1
 */
export function reconnectBackoffMs(attempt: number): number {
    const jitter = 0.75 + Math.random() * 0.5;
    return Math.round((BACKOFF_MS[Math.max(0, attempt - 1)] ?? MAX_BACKOFF_MS) * jitter);
}
