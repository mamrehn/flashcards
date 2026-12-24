/** One thing that happens later, unless it is cancelled before. */
export class Timeout {
    #timer: ReturnType<typeof setTimeout> | null = null;

    get isPending(): boolean {
        return this.#timer !== null;
    }

    /** Takes the place of what was pending. */
    start(action: () => void, delayMs: number): void {
        this.cancel();
        this.#timer = setTimeout(() => {
            this.#timer = null;
            action();
        }, delayMs);
    }

    cancel(): void {
        if (this.#timer !== null) clearTimeout(this.#timer);
        this.#timer = null;
    }
}
