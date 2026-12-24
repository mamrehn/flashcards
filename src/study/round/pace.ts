import { prefersReducedMotion } from '../../shared/dom.ts';

/**
 * One thing at a time: act, result, closure, next task. A step starts only
 * when the one before has finished moving, and all that is still to come can
 * be called off at once (undo, leaving the round).
 */
export class Pace {
    #sequence = new AbortController();

    /** Aborted as soon as the current sequence is called off. */
    get signal(): AbortSignal {
        return this.#sequence.signal;
    }

    /** After some time; at once for those who want less motion. */
    later(action: () => void, ms: number): void {
        const { signal } = this;
        setTimeout(
            () => {
                if (!signal.aborted) action();
            },
            prefersReducedMotion() ? 0 : ms
        );
    }

    /** @param movement - when it is interrupted, nothing follows */
    async after(movement: Promise<unknown>, action: () => void): Promise<void> {
        const { signal } = this;
        try {
            await movement;
        } catch {
            return;
        }
        if (!signal.aborted) action();
    }

    /** Calls off everything that is still to come. */
    cancel(): void {
        this.#sequence.abort();
        this.#sequence = new AbortController();
    }
}
