import type { ErrorCode } from '../../server/src/protocol.ts';
import { Timeout } from '../shared/timeout.ts';

const RETRY_MS = 3000;
const MAX_RETRIES = 20;

/** After these it is pointless to try the same join again. */
const FATAL_JOIN_CODES: ReadonlySet<ErrorCode> = new Set([
    'ROOM_NOT_FOUND',
    'ROOM_FULL',
    'ROOM_INACTIVE',
    'JOIN_DENIED',
    'JOIN_QUEUE_FULL',
    'INVALID_SESSION',
]);

export function isFatalJoinError(code: ErrorCode): boolean {
    return FATAL_JOIN_CODES.has(code);
}

/**
 * After a restart of the relay a room exists again only once its host has
 * restored it. A player who had a seat there keeps asking for a minute instead
 * of being thrown out.
 */
export class RoomReturn {
    readonly #timeout = new Timeout();
    #retries = 0;

    /** @returns false when it is no use waiting any longer */
    waitFor(joinAgain: () => void): boolean {
        if (this.#retries >= MAX_RETRIES) return false;
        this.#retries++;
        this.#timeout.start(joinAgain, RETRY_MS);
        return true;
    }

    reset(): void {
        this.#retries = 0;
        this.#timeout.cancel();
    }
}
