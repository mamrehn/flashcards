/** The sound on the board: a loop for every phase, and jingles between them. */
import type { MusicChoice } from '../../../../server/src/protocol.ts';
import { MUSIC_THEMES } from '../../music-themes.ts';
import {
    APPLAUSE_URL,
    type JingleName,
    type Loop,
    preloadThemes,
    trackUrl,
} from './audio-files.ts';
import { Jingle } from './jingle.ts';
import { LoopVoice } from './loop-voice.ts';

export class MusicPlayer {
    readonly #jingle = new Jingle();
    /** The first one plays, the other one waits for its turn. */
    #voices: readonly [LoopVoice, LoopVoice] = [new LoopVoice(), new LoopVoice()];
    #theme: MusicChoice = 'none';
    /** Null as well after a change of the theme: the next loop starts in any case. */
    #loop: Loop | null = null;
    /**
     * The standings go on where their song stopped, so nobody hears its opening
     * again and again. The question starts anew: its music builds up tension.
     */
    readonly #standingsPositions = new Map<MusicChoice, number>();

    preload(): void {
        preloadThemes(MUSIC_THEMES.map(({ id }) => id));
    }

    /** What plays goes on until the next call. */
    setTheme(theme: MusicChoice): void {
        if (theme === this.#theme) return;
        this.#theme = theme;
        this.#loop = null;
        preloadThemes([theme]);
    }

    playLoop(loop: Loop): void {
        if (this.#loop === loop && this.#voices[0].isPlaying) return;
        const position = this.#standingsPositions.get(this.#theme) ?? 0;
        this.#crossfade(loop, loop === 'leaderboard' ? position : 0);
    }

    /** Changes the theme; the loop that plays goes on in the new one. */
    switchTheme(theme: MusicChoice): void {
        const loop = this.#loop;
        this.setTheme(theme);
        if (loop && theme !== 'none') this.playLoop(loop);
    }

    /**
     * Plays a jingle on its own, then the loop. Without music it is quiet for
     * just as long.
     * @param onEnd - the moment for the screen to change, right before the loop
     */
    playJingle(name: JingleName, loop: Loop, onEnd: () => void): void {
        this.#fadeLoopOut();
        const url = this.#theme === 'none' ? null : trackUrl(this.#theme, name);
        this.#jingle.play(url, () => {
            onEnd();
            this.playLoop(loop);
        });
    }

    /** Starts from the beginning each time. */
    applaud(): void {
        this.#fadeLoopOut();
        this.#jingle.play(APPLAUSE_URL, () => {
            /* The results stay in silence. */
        });
    }

    stop(): void {
        this.#loop = null;
        this.#jingle.stop();
        for (const voice of this.#voices) voice.stop();
    }

    #crossfade(loop: Loop, startAt = 0): void {
        if (this.#theme === 'none') return;
        const [outgoing, incoming] = this.#voices;
        this.#voices = [incoming, outgoing];
        this.#loop = loop;
        incoming.start(trackUrl(this.#theme, loop), startAt, () => {
            this.#crossfade(loop);
        });
        outgoing.fadeOut();
    }

    #fadeLoopOut(): void {
        if (this.#loop === 'leaderboard') {
            this.#standingsPositions.set(this.#theme, this.#voices[0].resumePosition);
        }
        this.#loop = null;
        for (const voice of this.#voices) voice.fadeOut();
    }
}
