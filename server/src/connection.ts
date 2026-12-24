import { WebSocket } from 'ws';
import { errorText } from './log.ts';
import type { ErrorCode, ServerMessage, SessionReplacedCode } from './protocol.ts';
import { RateLimiter } from './rate-limiter.ts';

/**
 * Close code for a socket whose session was taken over by a newer connection
 * (second tab / device). Clients must not auto-reconnect on it, otherwise two
 * tabs would keep stealing the session from each other.
 */
const CLOSE_SESSION_REPLACED: SessionReplacedCode = 4000;
/** Standard code "service restart". */
const CLOSE_RESTART = 1012;
/** Missed pongs in a row after which a connection counts as dead. */
const MAX_MISSED_PONGS = 2;

/** What a connection is in the room it belongs to. */
export type Seat =
    | { readonly kind: 'none' }
    | { readonly kind: 'host'; readonly roomId: string }
    | { readonly kind: 'player'; readonly roomId: string; readonly sessionId: string }
    /** Waits at a locked room for the host's decision. */
    | { readonly kind: 'knocking'; readonly roomId: string; readonly requestId: string };

const NO_SEAT: Seat = { kind: 'none' };

/** One client socket: its seat, its liveness and its message budget. */
export class Connection {
    readonly rateLimiter = new RateLimiter();
    seat: Seat = NO_SEAT;
    restoredAt = 0;
    readonly #socket: WebSocket;
    #isAlive = true;
    #missedPongs = 0;

    constructor(socket: WebSocket) {
        this.#socket = socket;
    }

    get isOpen(): boolean {
        return this.#socket.readyState === WebSocket.OPEN;
    }

    send(message: ServerMessage): void {
        this.sendText(JSON.stringify(message));
    }

    /** Sends a message that is already serialized (the same text for a whole room). */
    sendText(text: string): void {
        if (!this.isOpen) return;
        // A socket can transition to CLOSING between the readyState check and
        // the write, in which case `ws` throws. Swallow it here: an exception
        // escaping a message handler would take down the whole process (and
        // with it every room on this machine), and one player whose socket died
        // mid-broadcast must not stop the question from reaching the rest.
        try {
            this.#socket.send(text);
        } catch (error) {
            console.warn('send failed:', errorText(error));
        }
    }

    sendError(code: ErrorCode, message: string): void {
        this.send({ type: 'error', code, message });
    }

    leaveSeat(): void {
        this.seat = NO_SEAT;
    }

    /** A newer connection took over this session: this one loses all powers. */
    replace(): void {
        this.leaveSeat();
        if (this.isOpen) this.#socket.close(CLOSE_SESSION_REPLACED, 'session replaced');
    }

    /** The process is about to end; clients reconnect on their own. */
    closeForRestart(): void {
        this.send({ type: 'server_restarting' });
        try {
            this.#socket.close(CLOSE_RESTART, 'server restart');
        } catch {
            /* already closing */
        }
    }

    terminate(): void {
        this.#socket.terminate();
    }

    /** Anything heard from the client proves that it is there. */
    markAlive(): void {
        this.#isAlive = true;
        this.#missedPongs = 0;
    }

    /**
     * Pings, but only terminates after 2 consecutive misses (~60 s grace).
     * Mobile browsers commonly throttle backgrounded WebSocket traffic, so a
     * single missed pong is too aggressive — players were getting terminated
     * mid-session whenever their phone briefly slept.
     */
    checkAlive(): void {
        if (!this.#isAlive) {
            this.#missedPongs++;
            if (this.#missedPongs >= MAX_MISSED_PONGS) {
                this.terminate();
                return;
            }
        }
        this.#isAlive = false;
        this.#socket.ping();
    }
}
