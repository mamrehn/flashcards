/** Before the first question, and for a moment whenever there is none. */
import type { ClientMessage, MusicChoice } from '../../../server/src/protocol.ts';
import { byId, makeButton, setHidden } from '../../shared/dom.ts';
import { MUSIC_CHOICES } from '../music-themes.ts';
import { AvatarBuilder } from './avatar-builder.ts';

const elements = {
    room: byId('waiting-room', HTMLElement),
    greeting: byId('lobby-welcome-title', HTMLElement),
    status: byId('waiting-message', HTMLElement),
    topics: byId('lobby-categories', HTMLElement),
    topicNames: byId('lobby-categories-list', HTMLElement),
    music: byId('lobby-music', HTMLElement),
    musicChoices: byId('lobby-music-options', HTMLElement),
};

type LobbyMessage = Extract<ClientMessage, { type: 'update_avatar' | 'cast_music_vote' }>;

export class WaitingRoom {
    readonly #send: (message: LobbyMessage) => void;
    readonly #avatarBuilder = new AvatarBuilder((avatar) =>
        this.#send({ type: 'update_avatar', avatar })
    );
    #vote: MusicChoice | null = null;

    constructor(send: (message: LobbyMessage) => void) {
        this.#send = send;
        this.#showVote();
    }

    get avatar(): string {
        return this.#avatarBuilder.avatar;
    }

    set avatar(avatar: string) {
        this.#avatarBuilder.restore(avatar);
    }

    set status(text: string) {
        elements.status.textContent = text;
    }

    /** During the game there is nothing to build or to vote for. */
    set isGameRunning(isRunning: boolean) {
        elements.room.classList.toggle('in-game', isRunning);
    }

    /** After the vote there is nothing left to choose. */
    set isVoteOver(isOver: boolean) {
        setHidden(elements.music, isOver);
    }

    greet(name: string): void {
        elements.greeting.textContent = `Du bist drin, ${name}!`;
    }

    showTopics(topics: readonly string[]): void {
        setHidden(elements.topics, topics.length === 0);
        elements.topicNames.textContent = topics.join(', ');
    }

    /** For the next room. */
    reset(): void {
        this.#vote = null;
        this.#showVote();
        this.isVoteOver = false;
        this.isGameRunning = false;
        this.showTopics([]);
    }

    /** Only the own vote: the counts are on the board. */
    #showVote(): void {
        elements.musicChoices.replaceChildren(
            ...MUSIC_CHOICES.map(({ id, label }) => {
                const isChosen = id === this.#vote;
                const button = makeButton(
                    `music-option${isChosen ? ' selected' : ''}`,
                    [label],
                    () => {
                        this.#vote = id;
                        this.#send({ type: 'cast_music_vote', choice: id });
                        this.#showVote();
                    }
                );
                button.setAttribute('aria-pressed', String(isChosen));
                return button;
            })
        );
    }
}
