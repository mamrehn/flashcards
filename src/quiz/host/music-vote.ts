/**
 * The class votes for the music of the game. Until then the teacher picks what
 * plays in the waiting room, also to let the class hear what there is.
 */
import type {
    ClientMessage,
    HostReconnectedMessage,
    MusicChoice,
    MusicTally,
    MusicVoteUpdate,
} from '../../../server/src/protocol.ts';
import { byId, make, makeButton, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { Timeout } from '../../shared/timeout.ts';
import { isMusicChoice, MUSIC_CHOICES } from '../music-themes.ts';
import type { MusicPlayer } from './music/music-player.ts';

const elements = {
    title: byId('votes-title', HTMLElement),
    hint: byId('votes-hint', HTMLElement),
    list: byId('host-music-list', HTMLElement),
};

const LOBBY_MUSIC_KEY = 'quiz_host_lobby_music';
const DEFAULT_LOBBY_MUSIC: MusicChoice = 'modern_minimal';
/** On a slower line the game starts with the music of the waiting room. */
const MAX_WAIT_MS = 1000;

function loadLobbyMusic(): MusicChoice {
    try {
        const saved = localStorage.getItem(LOBBY_MUSIC_KEY);
        return isMusicChoice(saved) ? saved : DEFAULT_LOBBY_MUSIC;
    } catch {
        return DEFAULT_LOBBY_MUSIC; // private mode
    }
}

function saveLobbyMusic(choice: MusicChoice): void {
    try {
        localStorage.setItem(LOBBY_MUSIC_KEY, choice);
    } catch {
        /* private mode */
    }
}

/** One choice: a tap plays it in the waiting room, the bar shows the votes. */
class VoteButton {
    readonly #choice: (typeof MUSIC_CHOICES)[number];
    readonly #count = make('span', 'vote-count');
    readonly button: HTMLButtonElement;

    constructor(choice: (typeof MUSIC_CHOICES)[number], onPress: () => void) {
        this.#choice = choice;
        const line = make('span', 'vote-line', make('span', '', choice.label));
        if (choice.id !== 'none') line.append(icon('sound', 24, 2.5));
        line.append(this.#count);
        this.button = makeButton('vote', [line, make('span', 'vote-bar')], onPress);
    }

    show(votes: number, most: number, playing: MusicChoice | null): void {
        const { button } = this;
        const { id, label } = this.#choice;
        this.#count.textContent = String(votes);
        button.setAttribute(
            'aria-label',
            `${label}, ${votes} ${votes === 1 ? 'Stimme' : 'Stimmen'}`
        );
        button.classList.toggle('leads', most > 0 && votes === most);
        button.style.setProperty('--share', `${most > 0 ? (votes / most) * 100 : 0}%`);
        // Once the class has voted, its music plays and nothing is left to set.
        button.disabled = playing === null;
        button.setAttribute('aria-pressed', String(id === playing));
    }
}

export class MusicVote {
    readonly #music: MusicPlayer;
    readonly #send: (message: ClientMessage) => boolean;
    /** Made once and then only updated: a tap is not lost while votes come in. */
    readonly #buttons = MUSIC_CHOICES.map((choice) => ({
        id: choice.id,
        view: new VoteButton(choice, () => {
            saveLobbyMusic(choice.id);
            this.#playInLobby(choice.id);
        }),
    }));
    readonly #timeout = new Timeout();
    #tally: Partial<MusicTally> = {};
    #isLocked = false;
    #winner: MusicChoice | null = null;
    #lobbyMusic = DEFAULT_LOBBY_MUSIC;
    /** Those who wait for the result, see close(). */
    #waiting: (() => void)[] = [];

    constructor(music: MusicPlayer, send: (message: ClientMessage) => boolean) {
        this.#music = music;
        this.#send = send;
        elements.list.replaceChildren(
            ...this.#buttons.map(({ view }) => make('li', '', view.button))
        );
    }

    /** In the waiting room. */
    open(): void {
        if (this.#isLocked) this.#show();
        else this.#playInLobby(loadLobbyMusic());
    }

    update({ tally, locked, winner }: MusicVoteUpdate): void {
        this.#tally = tally;
        this.#isLocked = locked;
        this.#winner = winner ?? this.#winner;
        this.#show();
        if (!locked) return;
        this.#music.switchTheme(this.#winner ?? 'none');
        this.#stopWaiting();
    }

    /** After a dropout. A restored room knows nothing of a vote that is over. */
    catchUp({ musicTally, musicLocked = false, musicWinner }: HostReconnectedMessage): void {
        this.#tally = musicTally ?? this.#tally;
        this.#isLocked ||= musicLocked;
        this.#winner = musicWinner ?? this.#winner;
        if (this.#isLocked && musicWinner) this.#music.setTheme(musicWinner);
        this.#show();
    }

    /**
     * Ends the vote. The result comes from the relay; waiting for it lets the
     * first jingle already play in the winning theme.
     */
    async close(): Promise<void> {
        if (this.#isLocked || !this.#send({ type: 'lock_music_vote' })) return;
        await new Promise<void>((resolve) => {
            this.#waiting.push(resolve);
            this.#timeout.start(() => this.#stopWaiting(), MAX_WAIT_MS);
        });
    }

    #stopWaiting(): void {
        this.#timeout.cancel();
        const waiting = this.#waiting;
        this.#waiting = [];
        for (const resolve of waiting) resolve();
    }

    #playInLobby(choice: MusicChoice): void {
        if (this.#isLocked) return;
        this.#lobbyMusic = choice;
        this.#music.setTheme(choice);
        if (choice === 'none') this.#music.stop();
        else this.#music.playLoop('lobby');
        this.#send({ type: 'set_lobby_music', theme: choice });
        this.#show();
    }

    get #title(): string {
        const winner = MUSIC_CHOICES.find(({ id }) => id === this.#winner)?.label;
        if (this.#isLocked) return `Musik: ${winner ?? 'Keine Musik'}`;
        const total = Object.values(this.#tally).reduce((sum, votes) => sum + votes, 0);
        if (total === 0) return 'Musik, noch keine Stimmen';
        return `Musik, ${total} ${total === 1 ? 'Stimme' : 'Stimmen'}`;
    }

    #show(): void {
        elements.title.textContent = this.#title;
        setHidden(elements.hint, this.#isLocked);
        const most = Math.max(...MUSIC_CHOICES.map(({ id }) => this.#tally[id] ?? 0));
        const playing = this.#isLocked ? null : this.#lobbyMusic;
        for (const { id, view } of this.#buttons) view.show(this.#tally[id] ?? 0, most, playing);
    }
}
