const TICK_MS = 100;

interface CountdownElements {
    /** Its width shows the time that is left. */
    readonly bar: HTMLElement;
    readonly seconds: HTMLElement;
}

interface CountdownEvents {
    /** Ten times a second, with the milliseconds that are left. */
    readonly onTick?: (remainingMs: number) => void;
    readonly onEnd: () => void;
}

/** The time for a question, as a shrinking bar and in seconds. */
export class Countdown {
    readonly #elements: CountdownElements;
    #interval: ReturnType<typeof setInterval> | null = null;

    constructor(elements: CountdownElements) {
        this.#elements = elements;
    }

    start(seconds: number, { onTick, onEnd }: CountdownEvents): void {
        this.stop();
        const totalMs = Math.max(1, seconds * 1000);
        const endsAt = Date.now() + totalMs;
        this.#show(totalMs, totalMs);
        this.#interval = setInterval(() => {
            const remainingMs = Math.max(0, endsAt - Date.now());
            this.#show(remainingMs, totalMs);
            onTick?.(remainingMs);
            if (remainingMs > 0) return;
            this.stop();
            onEnd();
        }, TICK_MS);
    }

    /** Leaves the bar as it is. */
    stop(): void {
        if (this.#interval !== null) clearInterval(this.#interval);
        this.#interval = null;
    }

    #show(remainingMs: number, totalMs: number): void {
        this.#elements.bar.style.width = `${(remainingMs / totalMs) * 100}%`;
        this.#elements.seconds.textContent = String(Math.ceil(remainingMs / 1000));
    }
}
