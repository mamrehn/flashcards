/** The sound files, see audio/themes/README.md. */
import type { MusicChoice, MusicThemeId } from '../../../../server/src/protocol.ts';

/** Music that goes on and on. */
export type Loop = 'lobby' | 'question' | 'leaderboard';
export type JingleName = 'new_question' | 'time_up';

const TRACKS: readonly (Loop | JingleName)[] = [
    'lobby',
    'question',
    'leaderboard',
    'new_question',
    'time_up',
];

/** The applause for the winners, the same for every theme and also without music. */
export const APPLAUSE_URL = 'audio/final.opus';

export function trackUrl(theme: MusicThemeId, track: Loop | JingleName): string {
    return `audio/themes/${theme}/${track}.opus`;
}

const requested = new Set<string>();

async function preload(url: string): Promise<void> {
    try {
        await fetch(url, { cache: 'force-cache' });
    } catch {
        /* It is tried again when it has to play. */
    }
}

/** Loads the files ahead of time, each once: a jingle has to start on its cue. */
export function preloadThemes(themes: readonly MusicChoice[]): void {
    const urls = themes
        .filter((theme) => theme !== 'none')
        .flatMap((theme) => TRACKS.map((track) => trackUrl(theme, track)));
    for (const url of [APPLAUSE_URL, ...urls]) {
        if (requested.has(url)) continue;
        requested.add(url);
        void preload(url);
    }
}
