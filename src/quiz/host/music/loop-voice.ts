import { Timeout } from '../../../shared/timeout.ts';
import { startPlaying } from './start-playing.ts';
import { VolumeRamp } from './volume-ramp.ts';

/** Two passes of a loop, or two tracks, overlap this long. */
const FADE_MS = 250;
const FADE_S = FADE_MS / 1000;
const VOLUME = 0.7;
/**
 * `timeupdate` comes only every ~250 ms: the next pass would start that late,
 * an audible hiccup. From this long before the end a timer takes over. The
 * event stays the fallback, because timers are slowed down in hidden tabs.
 */
const TIMER_WINDOW_S = 0.6;
/** Nearer to the end than this it is not worth going on from there. */
const MIN_REST_S = 1;

/** One of the two voices that take turns: while one fades out, the other fades in. */
export class LoopVoice {
    readonly #audio = new Audio();
    readonly #ramp = new VolumeRamp(this.#audio);
    readonly #overlapTimer = new Timeout();
    /** Called once, when the next pass has to begin. */
    #onOverlap: (() => void) | null = null;

    constructor() {
        this.#audio.preload = 'auto';
        this.#audio.addEventListener('timeupdate', () => {
            this.#watchForEnd();
        });
    }

    get isPlaying(): boolean {
        return !this.#audio.paused;
    }

    /** Where to go on next time, when it is faded out now: in seconds, 0 near the end. */
    get resumePosition(): number {
        const position = this.#audio.currentTime + FADE_S;
        // Without a file the duration is NaN, which compares as false.
        return position < this.#audio.duration - MIN_REST_S ? position : 0;
    }

    /**
     * Fades in.
     * @param startAt - in seconds
     * @param onOverlap - the file is about to end. The files are longer than
     *   their loop by just that overlap (see audio/themes/README.md).
     */
    start(url: string, startAt: number, onOverlap: () => void): void {
        this.#forgetEnd();
        this.#audio.src = url;
        // Before the file has loaded: the browser goes there as soon as it has.
        this.#audio.currentTime = startAt;
        this.#ramp.set(0);
        void startPlaying(this.#audio);
        this.#ramp.to(VOLUME, FADE_MS);
        this.#onOverlap = onOverlap;
    }

    fadeOut(): void {
        this.#forgetEnd();
        if (this.isPlaying) this.#ramp.to(0, FADE_MS, () => this.#audio.pause());
    }

    stop(): void {
        this.#forgetEnd();
        this.#audio.pause();
        this.#ramp.set(0);
    }

    #forgetEnd(): void {
        this.#overlapTimer.cancel();
        this.#onOverlap = null;
    }

    #watchForEnd(): void {
        const { paused, ended, duration, currentTime, playbackRate } = this.#audio;
        // At the very end it may already count as paused.
        if (!this.#onOverlap || (paused && !ended)) return;
        if (!Number.isFinite(duration) || duration <= FADE_S) return;
        const secondsLeft = duration - currentTime - FADE_S;
        if (secondsLeft <= 0.005) {
            const onOverlap = this.#onOverlap;
            this.#forgetEnd();
            onOverlap();
        } else if (secondsLeft < TIMER_WINDOW_S) {
            this.#overlapTimer.start(
                () => {
                    this.#watchForEnd();
                },
                (secondsLeft / playbackRate) * 1000
            );
        }
    }
}
