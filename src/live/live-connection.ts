/** The line of a host or a player to the relay, which comes back by itself. */
import type { ClientMessage, SessionReplacedCode } from '../../server/src/protocol.ts';
import { logger } from '../shared/logger.ts';
import { connectWithRetry, reconnectBackoffMs } from './connect.ts';
import { HeartbeatSocket } from './heartbeat-socket.ts';
import { sayLastWord } from './last-word.ts';
import { handleMessage, type MessageHandlers } from './messages.ts';
import { serverUrl } from './server-url.ts';

/**
 * Sent when a newer connection took over this seat (second tab or device).
 * Never connect again on it, or two tabs would keep stealing it from each other.
 */
const CLOSE_SESSION_REPLACED: SessionReplacedCode = 4000;
const MAX_ATTEMPTS = 30;

export interface LiveConnectionOptions {
    /**
     * What to say on a new line to get the old seat back; null while there is
     * none, which also means that a lost line stays lost.
     */
    readonly greeting: () => ClientMessage | null;
    /** What to do on each message. */
    readonly on: MessageHandlers;
    /** An attempt to come back begins (or is announced, see `pausesFirst`). */
    readonly onRetry: (notice: string) => void;
    /** This seat is now open in another tab or on another device. */
    readonly onReplaced: () => void;
    readonly onGiveUp: () => void;
    /** The line was lost before there was a seat to come back to. */
    readonly onLostWithoutSeat?: () => void;
    /**
     * Wait a moment before the first attempt already. For the many: after a
     * dropout of the whole class, their phones would all come at once.
     */
    readonly pausesFirst?: boolean;
}

export class LiveConnection {
    readonly #options: LiveConnectionOptions;
    #socket: HeartbeatSocket | null = null;
    #attempts = 0;
    /** The attempt under way. A result that comes after close() finds another one here. */
    #pending: symbol | null = null;
    /** Closed by us, or taken over by another tab: nothing connects by itself any more. */
    #isOver = false;

    constructor(options: LiveConnectionOptions) {
        this.#options = options;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.#wake();
        });
        addEventListener('online', () => {
            this.#onNetworkBack();
        });
    }

    get isOpen(): boolean {
        return this.#socket?.isOpen === true;
    }

    /**
     * Connects for the first time and introduces itself.
     * @returns false when the server can't be reached
     */
    async open(introduction: ClientMessage): Promise<boolean> {
        this.start();
        return this.#connect(() => introduction);
    }

    /** Connects with the greeting and keeps trying until the server is there. */
    resume(): void {
        this.start();
        if (this.#options.pausesFirst) void this.#attempt();
        else this.#retry();
    }

    /** Forgets an earlier end and earlier attempts. */
    start(): void {
        this.#isOver = false;
        this.#attempts = 0;
    }

    /** @returns whether the message went out */
    send(message: ClientMessage): boolean {
        return this.#socket?.send(message) === true;
    }

    /**
     * The server took us in: the next dropout has all its attempts again. Not
     * when the socket opens, because that alone proves nothing.
     */
    confirm(): void {
        this.#attempts = 0;
    }

    /** Ends the connection; nothing comes back by itself any more. */
    close(): void {
        void this.#release()?.close();
    }

    /**
     * Ends the connection with a last word. When the line is down at the
     * moment, it goes over one of its own.
     * @returns once the word has gone out
     */
    async closeWith(word: ClientMessage): Promise<void> {
        const greeting = this.#options.greeting();
        const socket = this.#release();
        if (socket?.send(word)) await socket.close();
        else if (greeting) await sayLastWord(greeting, word);
    }

    /** From now on nothing connects by itself. */
    #release(): HeartbeatSocket | null {
        const socket = this.#socket;
        this.#isOver = true;
        this.#pending = null;
        this.#socket = null;
        return socket;
    }

    /** @returns whether the line is open now */
    async #connect(greeting: () => ClientMessage | null): Promise<boolean> {
        const attempt = Symbol('attempt');
        this.#pending = attempt;
        let socket: WebSocket;
        try {
            socket = await connectWithRetry(serverUrl());
        } catch {
            if (this.#pending === attempt) this.#pending = null;
            return false;
        }
        const message = this.#pending === attempt ? greeting() : null;
        if (!message) {
            // Left while the connection was being made.
            socket.close();
            return true;
        }
        this.#pending = null;
        this.#socket?.release();
        this.#socket = new HeartbeatSocket(socket, {
            onMessage: (message) => handleMessage(message, this.#options.on),
            onClose: (code) => {
                this.#onClosed(code);
            },
        });
        logger.log('Connected to the relay');
        this.#socket.send(message);
        return true;
    }

    #onClosed(code: number): void {
        logger.log('Connection to the relay closed', code);
        if (code === CLOSE_SESSION_REPLACED) {
            this.#isOver = true;
            this.#options.onReplaced();
        } else if (this.#options.greeting()) {
            this.#retry();
        } else {
            this.#options.onLostWithoutSeat?.();
        }
    }

    get #canConnect(): boolean {
        return !this.#isOver && !this.#pending && !this.isOpen && this.#options.greeting() !== null;
    }

    /** Announces an attempt and makes it, at once or after a pause. */
    #retry(): void {
        if (!this.#canConnect) return;
        if (this.#attempts >= MAX_ATTEMPTS) {
            this.#options.onGiveUp();
            return;
        }
        this.#attempts++;
        this.#options.onRetry(
            `Verbindung unterbrochen. Neuer Versuch ${this.#attempts}/${MAX_ATTEMPTS}…`
        );
        if (this.#options.pausesFirst) this.#afterPause(() => void this.#attempt());
        else void this.#attempt();
    }

    async #attempt(): Promise<void> {
        if (!this.#canConnect) return;
        const isDone = await this.#connect(this.#options.greeting);
        if (isDone || this.#isOver) return;
        if (this.#options.pausesFirst) this.#retry();
        // Not giving up: a weak mobile line can use up all tries of one attempt.
        else this.#afterPause(() => this.#retry());
    }

    #afterPause(action: () => void): void {
        setTimeout(action, reconnectBackoffMs(this.#attempts));
    }

    /**
     * Back in the foreground. A hidden tab's timers are slowed down, long
     * enough for a proxy to lose patience, so show a sign of life at once; and
     * a mobile network may have dropped the line without a `close` event.
     */
    #wake(): void {
        this.#socket?.ping();
        this.#comeBack();
    }

    /**
     * The network is back, so don't wait for the next attempt. Often the close
     * event of the old line comes much later.
     */
    #onNetworkBack(): void {
        if (this.#isOver || this.#pending || this.isOpen) return;
        this.#attempts = 0;
        this.#comeBack();
    }

    #comeBack(): void {
        if (this.#options.pausesFirst) void this.#attempt();
        else this.#retry();
    }
}
