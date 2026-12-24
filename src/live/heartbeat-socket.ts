/**
 * An open WebSocket that notices when the line is dead.
 *
 * The server pings every 30 s at the WebSocket protocol level and the browser
 * answers by itself, but (a) some proxies (carrier NAT, corporate firewalls)
 * only see application frames as activity and drop the line after ~60 s of
 * silence, and (b) when the server's network goes dark without closing the
 * connection, the browser may keep the socket open for a long time. So we send
 * `heartbeat` every 25 s, the server answers `heartbeat_ack`, and a watchdog
 * closes the socket when nothing at all was heard for too long.
 */
import type { ClientMessage, ServerMessage } from '../../server/src/protocol.ts';
import { isPlainObject, parseJson } from '../shared/json.ts';
import { logger } from '../shared/logger.ts';

const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_SILENCE_MS = 60_000;
const WATCHDOG_INTERVAL_MS = 10_000;

export interface SocketListener {
    readonly onMessage: (message: ServerMessage) => void;
    readonly onClose: (code: number) => void;
}

const isPageVisible = (): boolean => document.visibilityState === 'visible';

export class HeartbeatSocket {
    readonly #socket: WebSocket;
    readonly #listening = new AbortController();
    readonly #watchdog: ReturnType<typeof setInterval>;
    #heartbeat: ReturnType<typeof setTimeout> | undefined;
    #lastHeard = Date.now();
    #lastTick = Date.now();

    /** @param socket - already open */
    constructor(socket: WebSocket, { onMessage, onClose }: SocketListener) {
        this.#socket = socket;
        const { signal } = this.#listening;
        socket.addEventListener(
            'message',
            ({ data }) => {
                this.#lastHeard = Date.now();
                const message = parseJson(String(data));
                // The relay is ours: what it sends has the shape of its protocol.
                if (isPlainObject(message)) onMessage(message as unknown as ServerMessage);
            },
            { signal }
        );
        socket.addEventListener(
            'close',
            ({ code }) => {
                this.release();
                onClose(code);
            },
            { signal }
        );
        socket.addEventListener(
            'error',
            (error) => {
                logger.error('WebSocket error:', error);
            },
            { signal }
        );
        this.#scheduleHeartbeat();
        this.#watchdog = setInterval(() => {
            this.#check();
        }, WATCHDOG_INTERVAL_MS);
    }

    get isOpen(): boolean {
        return this.#socket.readyState === WebSocket.OPEN;
    }

    /** @returns whether the message went out */
    send(message: ClientMessage): boolean {
        if (!this.isOpen) return false;
        this.#socket.send(JSON.stringify(message));
        // Any frame is activity: the next heartbeat is due a full interval later.
        this.#scheduleHeartbeat();
        return true;
    }

    /** Shows the way to the server that we are still here. */
    ping(): void {
        this.send({ type: 'heartbeat' });
    }

    /** Hears nothing more from this socket; it was replaced or given up. */
    release(): void {
        this.#listening.abort();
        clearTimeout(this.#heartbeat);
        clearInterval(this.#watchdog);
    }

    /**
     * Ends the connection for good.
     * @returns once everything has gone out and the line is closed
     */
    close(): Promise<void> {
        this.release();
        const isClosed = new Promise<void>((resolve) => {
            this.#socket.addEventListener('close', () => resolve(), { once: true });
        });
        this.#socket.close();
        return isClosed;
    }

    #scheduleHeartbeat(): void {
        clearTimeout(this.#heartbeat);
        this.#heartbeat = setTimeout(() => {
            this.ping();
        }, HEARTBEAT_INTERVAL_MS);
    }

    /**
     * Silence only proves the line dead if we were awake to listen: a locked
     * phone or a background tab slows these ticks down or freezes them.
     * Closing on that dropped students the moment they came back to the tab.
     */
    #check(): void {
        const now = Date.now();
        const wasThrottled = now - this.#lastTick > WATCHDOG_INTERVAL_MS * 2;
        this.#lastTick = now;
        if (!this.isOpen) return;
        if (wasThrottled || !isPageVisible()) {
            // Start counting anew and ask instead. If the line is dead, the
            // question stays unanswered and a later tick closes it.
            this.#lastHeard = now;
            if (isPageVisible()) this.ping();
            return;
        }
        const silence = now - this.#lastHeard;
        if (silence <= MAX_SILENCE_MS) return;
        logger.warn(`Nothing heard for ${Math.round(silence / 1000)} s, connecting anew.`);
        this.#socket.close();
    }
}
