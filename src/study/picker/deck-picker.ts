/** The first screen: which decks to practise, or to read. */
import { uiConfirm } from '../../shared/dialog.ts';
import { byId, make, onClick } from '../../shared/dom.ts';
import { parseJson } from '../../shared/json.ts';
import { readStorage, writeStorage } from '../../shared/storage.ts';
import { Timeout } from '../../shared/timeout.ts';
import type { RoundSource } from '../round/round.ts';
import type { StudyData } from '../study-data.ts';
import { searchTopics, type Topic } from '../topics.ts';
import { cardCount } from '../wording.ts';
import { DeckSelection } from './deck-selection.ts';
import { showMenuSummary } from './menu-summary.ts';
import { TopicFolder } from './topic-folder.ts';
import { showTypeLegend } from './type-legend.ts';

const elements = {
    list: byId('saved-decks', HTMLElement),
    search: byId('deck-search', HTMLInputElement),
    searchBox: byId('deck-search-box', HTMLElement),
    selectActions: byId('select-actions', HTMLElement),
    selectAll: byId('select-all-decks', HTMLButtonElement),
    selectNone: byId('deselect-all-decks', HTMLButtonElement),
    start: byId('start-selected-decks', HTMLButtonElement),
    read: byId('read-mode-btn', HTMLButtonElement),
};

const SELECTION_KEY = 'deckSelection';
const SEARCH_DELAY_MS = 250;
/** From so many decks on, searching is quicker than looking. */
const MIN_FOR_SEARCH = 4;

const loadSelection = (): DeckSelection =>
    new DeckSelection(parseJson(readStorage(SELECTION_KEY) ?? 'null'));

export interface PickerEvents {
    readonly onStart: (source: RoundSource) => void;
    readonly onRead: (source: RoundSource) => void;
    readonly onOpenProgress: () => void;
}

export class DeckPicker {
    readonly #data: StudyData;
    readonly #events: PickerEvents;
    readonly #searchDelay = new Timeout();
    /** Kept, so a returning student finds everything ready to start. */
    #selection = loadSelection();
    #folders: readonly TopicFolder[] = [];
    /** The titles of the topics that are open. */
    readonly #open = new Set<string>();
    #wasSingleOpened = false;

    constructor(data: StudyData, events: PickerEvents) {
        this.#data = data;
        this.#events = events;
        onClick(elements.selectAll, () => {
            this.#selectShown(true);
        });
        onClick(elements.selectNone, () => {
            this.#selectShown(false);
        });
        elements.search.addEventListener('input', () => {
            this.#searchDelay.start(() => {
                this.show();
            }, SEARCH_DELAY_MS);
        });
        onClick(elements.start, () => {
            this.#go(events.onStart);
        });
        onClick(elements.read, () => {
            this.#go(events.onRead);
        });
    }

    /** With the saved decks and what is known about them. */
    show(term = elements.search.value.trim()): void {
        showMenuSummary(this.#data, this.#events.onOpenProgress);
        const { topics } = this.#data.decks;
        // The first visit looks different: importing comes first.
        document.body.classList.toggle('has-decks', topics.length > 0);
        showTypeLegend(topics);
        elements.searchBox.hidden = topics.length < MIN_FOR_SEARCH && !term;
        elements.selectActions.hidden = topics.length < 2;
        this.#openSingle(topics);

        const found = searchTopics(topics, term);
        this.#folders = found.map((topic, index) => this.#folderOf(topic, index));
        const nothing =
            topics.length > 0 && found.length === 0
                ? [make('p', 'deck-list-empty', `Keine Decks zu „${term}“ gefunden.`)]
                : [];
        elements.list.replaceChildren(...this.#folders.map(({ element }) => element), ...nothing);
        this.#showSelection();
    }

    /** New decks are chosen, open and in view: they are what the student wants to learn. */
    showImported(names: readonly string[]): void {
        const isNew = ({ decks }: Topic): boolean => decks.some((name) => names.includes(name));
        const topics = this.#data.decks.topics.filter((topic) => isNew(topic));
        if (topics.length > 0) this.#selection.selectOnly(topics);
        for (const { title } of topics) this.#open.add(title);
        this.show('');
        // On a phone, its place in the alphabet is often below the fold.
        const first = this.#folders.find(({ topic }) => isNew(topic));
        requestAnimationFrame(() => {
            first?.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
    }

    /** Another tab may have changed the selection. */
    reload(): void {
        this.#selection = loadSelection();
        this.show();
    }

    /** With a single deck there is nothing to look for: it is open, unless it was closed. */
    #openSingle(topics: readonly Topic[]): void {
        const [single] = topics;
        if (topics.length !== 1 || !single || this.#wasSingleOpened) return;
        this.#wasSingleOpened = true;
        this.#open.add(single.title);
    }

    #folderOf(topic: Topic, index: number): TopicFolder {
        const { title, cards, decks } = topic;
        return new TopicFolder({
            topic,
            id: `topic-panel-${index + 1}`,
            words: this.#data.decks.wordsOf(decks[0] ?? title),
            count: this.#data.levelsOf(cards),
            selection: this.#selection,
            isOpen: this.#open.has(title),
            onToggle: (isOpen) => {
                if (isOpen) this.#open.add(title);
                else this.#open.delete(title);
            },
            onChange: () => {
                this.#showSelection();
            },
            onDelete: () => this.#delete(topic),
        });
    }

    /** "Alle" and "Keine" mean the decks in the list, not those a search left out. */
    #selectShown(isSelected: boolean): void {
        for (const folder of this.#folders) {
            this.#selection.setTopic(folder.topic, isSelected);
            folder.refresh();
        }
        this.#showSelection();
    }

    /** What is chosen, also outside of a search. */
    get #source(): RoundSource {
        const chosen = this.#data.decks.topics
            .map((topic) => ({ topic, cards: this.#selection.cardsOf(topic) }))
            .filter(({ cards }) => cards.length > 0);
        return {
            kind: 'decks',
            decks: chosen.flatMap(({ topic }) => topic.decks),
            cards: chosen.flatMap(({ cards }) => cards),
        };
    }

    /** Every change of the selection ends here, so here it is remembered. */
    #showSelection(): void {
        writeStorage(SELECTION_KEY, JSON.stringify(this.#selection.toJson()));
        const { length } = this.#source.cards;
        elements.start.disabled = length === 0;
        elements.read.disabled = length === 0;
        elements.start.textContent =
            length === 0 ? 'Deck auswählen' : `${cardCount(length)} lernen`;
    }

    #go(open: (source: RoundSource) => void): void {
        const source = this.#source;
        if (source.cards.length > 0) open(source);
    }

    async #delete({ title, decks }: Topic): Promise<void> {
        const isConfirmed = await uiConfirm(`Möchtest du das Deck „${title}“ wirklich löschen?`, {
            confirmText: 'Löschen',
            danger: true,
        });
        if (!isConfirmed) return;
        this.#data.decks.remove(decks);
        this.show();
    }
}
