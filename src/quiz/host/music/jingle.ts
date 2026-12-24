import { Timeout } from '../../../shared/timeout.ts';
import { startPlaying } from './start-playing.ts';

const VOLUME = 0.85;
/** The screen changes with its end: long enough to read the topic, also in silence. */
const MIN_MS = 1800;
/** A file that neither plays nor fails must not hold up the quiz. */
const MAX_MS = 6000;

/** A short piece that plays once and says when it is over. */
export class Jingle {
    readonly #audio = new Audio();
    readonly #limit = new Timeout();
    readonly #rest = new Timeout();
    #startedAt = 0;
    #onEnd: (() => void) | null = null;

    constructor() {
        this.#audio.preload = 'auto';
        this.#audio.volume = VOLUME;
        for (const type of ['ended', 'error']) {
            this.#audio.addEventListener(type, () => {
                this.#finish();
            });
        }
    }

    /** @param url - null for silence that takes just as long */
    play(url: string | null, onEnd: () => void): void {
        this.#startedAt = Date.now();
        this.#onEnd = onEnd;
        if (url === null) {
            this.#finish();
            return;
        }
        this.#audio.src = url;
        this.#limit.start(() => {
            this.#finish();
        }, MAX_MS);
        void this.#start(onEnd);
    }

    stop(): void {
        this.#onEnd = null;
        this.#limit.cancel();
        this.#rest.cancel();
        this.#audio.pause();
    }

    async #start(onEnd: () => void): Promise<void> {
        const isPlaying = await startPlaying(this.#audio);
        // Not when the next jingle has begun and cut this one off.
        if (!isPlaying && this.#onEnd === onEnd) this.#finish();
    }

    /** Several signs of the end can come together; only the first one counts. */
    #finish(): void {
        const onEnd = this.#onEnd;
        this.#onEnd = null;
        this.#limit.cancel();
        if (!onEnd) return;
        const restMs = this.#startedAt + MIN_MS - Date.now();
        if (restMs > 0) this.#rest.start(onEnd, restMs);
        else onEnd();
    }
}
