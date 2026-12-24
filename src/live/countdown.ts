const TICK_MS = 100;

interface CountdownEvents {
    /** Ten times a second, with the milliseconds that are left. */
    readonly onTick?: (remainingMs: number) => void;
    readonly onEnd: () => void;
}

/**
 * The time for a question, as a bar that fills like every other progress in
 * the app: it shows how far the thinking has come. Running empty it said that
 * something bad is about to happen.
 */
export class Countdown {
    /** Its width shows the time that is gone. */
    readonly #bar: HTMLElement;
    #interval: ReturnType<typeof setInterval> | null = null;

    constructor(bar: HTMLElement) {
        this.#bar = bar;
    }

    /**
     * @param seconds - until the end
     * @param secondsGone - before now: after a dropout the bar goes on where it was
     */
    start(seconds: number, { onTick, onEnd }: CountdownEvents, secondsGone = 0): void {
        this.stop();
        const totalMs = Math.max(1, seconds * 1000);
        const endsAt = Date.now() + totalMs;
        this.#show(secondsGone, secondsGone + seconds);
        this.#interval = setInterval(() => {
            const remainingMs = Math.max(0, endsAt - Date.now());
            this.#show(secondsGone + seconds - remainingMs / 1000, secondsGone + seconds);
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

    #show(secondsGone: number, total: number): void {
        this.#bar.style.width = `${Math.min(1, secondsGone / total) * 100}%`;
        const label = `Zeit: ${Math.min(Math.floor(secondsGone), Math.round(total))} von ${Math.round(total)} Sekunden`;
        const track = this.#bar.parentElement;
        if (track?.getAttribute('aria-label') !== label) track?.setAttribute('aria-label', label);
    }
}
