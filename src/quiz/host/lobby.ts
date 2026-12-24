/** The waiting room: who has joined, in the order in which they came. */
import { byId, make, makeButton, onClick, setHidden } from '../../shared/dom.ts';
import { avatarFigure } from '../pieces.ts';
import type { Player } from './players.ts';

const elements = {
    count: byId('player-count', HTMLElement),
    countWords: byId('player-count-words', HTMLElement),
    players: byId('players-list', HTMLElement),
    start: byId('start-questions-btn', HTMLButtonElement),
};

const LONG_NAME = 7;

interface LobbyEvents {
    readonly onStart: () => unknown;
    readonly onRename: (id: string) => unknown;
}

function crowdOf(count: number): 'class' | 'many' | 'crowd' {
    if (count > 35) return 'crowd';
    return count > 30 ? 'many' : 'class';
}

export class Lobby {
    readonly #events: LobbyEvents;
    readonly #items = new Map<string, HTMLLIElement>();

    constructor(events: LobbyEvents) {
        this.#events = events;
        onClick(elements.start, events.onStart);
    }

    /** @param canRename - only until the first question: the names are part of the game then */
    show(players: readonly Player[], canRename: boolean): void {
        const present = players.filter(({ isConnected }) => isConnected).length;
        elements.count.textContent = String(present);
        elements.countWords.textContent = present === 1 ? 'ist dabei' : 'sind dabei';
        elements.players.dataset['crowd'] = crowdOf(players.length);
        elements.players.replaceChildren(
            ...players.map((player) => this.#playerItem(player, canRename))
        );
        // It stays when someone is gone for a moment, for example to reload.
        setHidden(elements.start, players.length === 0);
    }

    /** Those who are on the board already keep their item: only new names slide in. */
    #playerItem({ id, name, avatar, isConnected }: Player, canRename: boolean): HTMLLIElement {
        const item = this.#items.get(id) ?? make('li', 'player-item');
        this.#items.set(id, item);
        item.classList.toggle('disconnected', !isConnected);
        item.classList.toggle('long-name', name.length > LONG_NAME);
        item.replaceChildren(avatarFigure(avatar), make('span', 'player-name', name));
        if (!isConnected) item.append(make('span', 'sr-only', '(getrennt)'));
        if (canRename) item.append(this.#renameButton(id, name));
        return item;
    }

    /** It covers the whole name, so the class sees no extra signs. */
    #renameButton(id: string, name: string): HTMLButtonElement {
        const button = makeButton('player-rename-btn', [], () => this.#events.onRename(id));
        button.title = 'Namen durch einen Zufallsnamen ersetzen';
        button.setAttribute('aria-label', `Namen von ${name} durch einen Zufallsnamen ersetzen`);
        return button;
    }
}
