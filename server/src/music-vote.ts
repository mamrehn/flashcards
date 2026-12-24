import type { MusicChoice, MusicTally, MusicThemeId, MusicVoteUpdate } from './protocol.ts';

const MUSIC_THEMES: readonly MusicThemeId[] = [
    'arcade',
    'cinematic',
    'modern_minimal',
    'classical',
    'lofi',
];
const MUSIC_CHOICES: ReadonlySet<unknown> = new Set([...MUSIC_THEMES, 'none']);
const DEFAULT_LOBBY_THEME: MusicChoice = 'modern_minimal';

export function isMusicChoice(value: unknown): value is MusicChoice {
    return MUSIC_CHOICES.has(value);
}

/** The players' vote on the music of a quiz, one per player. */
export class MusicVote {
    /** The host's music in the lobby. It only matters when nobody votes. */
    lobbyTheme = DEFAULT_LOBBY_THEME;
    #winner: MusicChoice | null = null;
    readonly #votes = new Map<string, MusicChoice>();

    get isLocked(): boolean {
        return this.#winner !== null;
    }

    get winner(): MusicChoice | null {
        return this.#winner;
    }

    cast(sessionId: string, choice: MusicChoice): void {
        this.#votes.set(sessionId, choice);
    }

    lock(): void {
        this.#winner = this.#decide();
    }

    tally(): MusicTally {
        const tally = {
            none: 0,
            arcade: 0,
            cinematic: 0,
            modern_minimal: 0,
            classical: 0,
            lofi: 0,
        };
        for (const choice of this.#votes.values()) tally[choice]++;
        return tally;
    }

    update(): MusicVoteUpdate {
        return {
            type: 'music_vote_update',
            tally: this.tally(),
            locked: this.isLocked,
            ...(this.#winner ? { winner: this.#winner } : {}),
        };
    }

    #decide(): MusicChoice {
        // Nobody voted: the music the host picked for the lobby carries on.
        if (this.#votes.size === 0) return this.lobbyTheme;
        const tally = this.tally();
        const most = Math.max(...MUSIC_THEMES.map((theme) => tally[theme]));
        // 'none' wins outright if it has at least as many votes as the leading theme.
        if (tally.none >= most) return 'none';
        // A theme only wins if it's the *unique* leader — ties go to 'none'.
        const [leader, second] = MUSIC_THEMES.filter((theme) => tally[theme] === most);
        return leader && !second ? leader : 'none';
    }
}
