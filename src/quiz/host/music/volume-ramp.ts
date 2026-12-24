const TICK_MS = 20;

/** Turns the volume of an audio element up or down, step by step. */
export class VolumeRamp {
    readonly #audio: HTMLAudioElement;
    #interval: ReturnType<typeof setInterval> | null = null;

    constructor(audio: HTMLAudioElement) {
        this.#audio = audio;
    }

    /** At once; ends a ramp under way. */
    set(volume: number): void {
        this.#stop();
        this.#audio.volume = Math.min(1, Math.max(0, volume));
    }

    /** From where it is now. Takes the place of a ramp under way. */
    to(volume: number, durationMs: number, onDone?: () => void): void {
        this.#stop();
        const start = this.#audio.volume;
        const steps = Math.max(1, Math.round(durationMs / TICK_MS));
        let step = 0;
        this.#interval = setInterval(() => {
            step++;
            this.#audio.volume = Math.min(
                1,
                Math.max(0, start + (volume - start) * (step / steps))
            );
            if (step < steps) return;
            this.set(volume);
            onDone?.();
        }, TICK_MS);
    }

    #stop(): void {
        if (this.#interval !== null) clearInterval(this.#interval);
        this.#interval = null;
    }
}
