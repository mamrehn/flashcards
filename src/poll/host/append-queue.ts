import { Timeout } from '../../shared/timeout.ts';

/**
 * The relay lets a client send 20 messages a second for as long as it likes.
 * This is 16 of them, so even a whole class at once stays below the limit
 * (tests/unit/relay-rate-limit.test.ts).
 */
export const HOST_APPEND_BATCH = 8;
export const HOST_APPEND_INTERVAL_MS = 500;

/**
 * Names on their way onto a running ballot. They come in bursts: a host that
 * was away for a moment learns about everybody who joined meanwhile at once.
 * Sent all together, the relay would drop some of them, or the host.
 */
export class AppendQueue {
    readonly #send: (option: string) => boolean;
    readonly #waiting: string[] = [];
    readonly #pause = new Timeout();

    /** @param send - returns false while there is no connection */
    constructor(send: (option: string) => boolean) {
        this.#send = send;
    }

    add(option: string): void {
        this.#waiting.push(option);
        this.flush();
    }

    /**
     * Sends the first ones at once, so a single latecomer appears right away,
     * and the others bit by bit. Without a connection they wait for the next call.
     */
    flush(): void {
        if (this.#pause.isPending) return;
        for (let sent = 0; sent < HOST_APPEND_BATCH; sent++) {
            const [option] = this.#waiting;
            if (option === undefined || !this.#send(option)) return;
            this.#waiting.shift();
        }
        if (this.#waiting.length === 0) return;
        this.#pause.start(() => {
            this.flush();
        }, HOST_APPEND_INTERVAL_MS);
    }

    /** The options of one vote must not end up in the next one. */
    clear(): void {
        this.#waiting.length = 0;
        this.#pause.cancel();
    }
}
