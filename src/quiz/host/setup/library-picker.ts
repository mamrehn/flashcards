/** The decks of the library that can be played live, to choose from a list. */
import { deckFileUrl, fetchLibrary, type LibraryDeck } from '../../../deck/library-manifest.ts';
import { byId, setHidden } from '../../../shared/dom.ts';
import { logger } from '../../../shared/logger.ts';

const elements = {
    picker: byId('library-picker', HTMLElement),
    select: byId('library-deck-select', HTMLSelectElement),
};

interface LibraryPickerEvents {
    readonly onLoading: () => void;
    readonly onLoaded: (file: File) => unknown;
    readonly onFailed: () => void;
}

function playableCount({ types }: LibraryDeck): number {
    return types.multipleChoice + types.matching;
}

async function loadDeckFile(deck: LibraryDeck): Promise<File> {
    const response = await fetch(deckFileUrl(deck));
    if (!response.ok) throw new Error(`The deck answered HTTP ${response.status}`);
    return new File([await response.blob()], deck.filename);
}

export class LibraryPicker {
    readonly #events: LibraryPickerEvents;
    #decks: readonly LibraryDeck[] = [];
    #latestLoad: symbol | null = null;

    constructor(events: LibraryPickerEvents) {
        this.#events = events;
        elements.select.addEventListener('change', () => void this.#load());
    }

    /** Fills the list. Without a connection there is none, and files still work. */
    async open(): Promise<void> {
        try {
            const { decks } = await fetchLibrary();
            this.#decks = decks
                .filter((deck) => playableCount(deck) > 0)
                .toSorted((a, b) => a.title.localeCompare(b.title, 'de'));
        } catch (error) {
            logger.log('No library:', error);
        }
        const options = this.#decks.map(
            (deck) => new Option(`${deck.title} (${playableCount(deck)} Fragen)`, deck.id)
        );
        elements.select.append(...options);
        setHidden(elements.picker, options.length === 0);
    }

    /** With the arrow keys several decks are chosen in a row: only the last one counts. */
    async #load(): Promise<void> {
        const deck = this.#decks.find(({ id }) => id === elements.select.value);
        if (!deck) return;
        const load = Symbol('load');
        this.#latestLoad = load;
        this.#events.onLoading();
        try {
            const file = await loadDeckFile(deck);
            if (this.#latestLoad === load) this.#events.onLoaded(file);
        } catch (error) {
            console.error('Could not load the deck:', error);
            if (this.#latestLoad === load) this.#events.onFailed();
        }
    }
}
