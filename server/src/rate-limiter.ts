/** Sustained messages per second. */
const TOKENS_PER_SECOND = 20;
/**
 * The burst headroom is what makes a legitimate classroom work. A poll host
 * reconciling after a reconnect emits one `append_option` per player
 * back-to-back; under the old flat per-second cliff those options were silently
 * dropped, and past 3x the cliff the host's socket was terminated outright —
 * disconnecting the whole room mid-lesson.
 */
const BURST = 60;
/**
 * Only a client still hammering long after its bucket ran dry is abusive;
 * legitimate clients back off as soon as their queue drains.
 */
const MAX_DROPPED = 200;
/**
 * Replying to every dropped frame is its own amplification, and on the client
 * each reply pops a toast — and on the poll host it used to abort the running
 * vote.
 */
const WARN_INTERVAL_MS = 1000;

export interface RateDecision {
    readonly action: 'accept' | 'drop' | 'terminate';
    /** Tell the client; at most once per second. */
    readonly warn: boolean;
}

/**
 * Token bucket of one connection, refilled lazily on each message so there is
 * no timer to leak.
 */
export class RateLimiter {
    #tokens = BURST;
    #filledAt = Date.now();
    #dropped = 0;
    #warnedAt = 0;

    /** Counts one message and says what to do with it. */
    take(now = Date.now()): RateDecision {
        this.#tokens = Math.min(
            BURST,
            this.#tokens + ((now - this.#filledAt) * TOKENS_PER_SECOND) / 1000
        );
        this.#filledAt = now;
        // A full bucket means the burst is over. Without this, single drops
        // over a long lesson added up until the socket was cut.
        if (this.#tokens >= BURST) this.#dropped = 0;
        if (this.#tokens >= 1) {
            this.#tokens--;
            return { action: 'accept', warn: false };
        }
        const warn = now - this.#warnedAt > WARN_INTERVAL_MS;
        if (warn) this.#warnedAt = now;
        this.#dropped++;
        return { action: this.#dropped > MAX_DROPPED ? 'terminate' : 'drop', warn };
    }
}
