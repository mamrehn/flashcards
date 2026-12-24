/** The names on the board of the waiting room. A tap on one lets the host change it. */
import { byId, make, makeButton, setHidden } from '../../shared/dom.ts';
import { nameKey, type Roster, type Voter } from './roster.ts';

const elements = {
    count: byId('player-count', HTMLElement),
    countWords: byId('player-count-words', HTMLElement),
    list: byId('players-list', HTMLElement),
    duplicatesHint: byId('duplicate-names-hint', HTMLElement),
};

/** Longer names get a smaller type size. */
const LONG_NAME = 9;

function crowdSize(count: number): 'class' | 'many' | 'crowd' {
    if (count > 35) return 'crowd';
    return count > 30 ? 'many' : 'class';
}

interface Chip {
    readonly button: HTMLButtonElement;
    readonly name: HTMLSpanElement;
}

export class GuestList {
    readonly #onRename: (id: string) => void;
    /** Kept between two renderings, so that only new names slide in. */
    #chips = new Map<string, Chip>();

    constructor(onRename: (id: string) => void) {
        this.#onRename = onRename;
    }

    render(roster: Roster): void {
        const { all, connected } = roster;
        const duplicates = roster.duplicateNames();
        elements.count.textContent = String(connected.length);
        elements.countWords.textContent = connected.length === 1 ? 'ist dabei' : 'sind dabei';
        elements.list.dataset['crowd'] = crowdSize(all.length);
        this.#chips = new Map(all.map(({ id }) => [id, this.#chips.get(id) ?? this.#newChip(id)]));
        for (const voter of all) this.#update(voter, duplicates.has(nameKey(voter.name)));
        elements.list.replaceChildren(...Array.from(this.#chips.values(), ({ button }) => button));
        setHidden(elements.duplicatesHint, duplicates.size === 0);
    }

    #newChip(id: string): Chip {
        const name = make('span', 'player-name');
        const button = makeButton('player-item player-chip', [name], () => {
            this.#onRename(id);
        });
        button.dataset['id'] = id;
        return { button, name };
    }

    #update({ id, name, isConnected }: Voter, isDuplicate: boolean): void {
        const chip = this.#chips.get(id);
        if (!chip) return;
        const { button } = chip;
        chip.name.textContent = name;
        button.classList.toggle('disconnected', !isConnected);
        button.classList.toggle('duplicate', isDuplicate);
        button.classList.toggle('long-name', name.length > LONG_NAME);
        button.setAttribute('aria-label', isConnected ? name : `${name} (getrennt)`);
        button.title = isDuplicate
            ? 'Dieser Name ist mehrfach im Raum. Tippen zum Ändern.'
            : 'Tippen, um den Namen zu ändern';
    }
}
