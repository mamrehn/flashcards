/** The reading view: all chosen cards below each other, to read, print or export. */
import { byId, make, onClick, setHidden } from '../../shared/dom.ts';
import { downloadText } from '../../shared/download.ts';
import { throttled } from '../../shared/throttled.ts';
import type { DeckCard } from '../deck-card.ts';
import { showMessage } from '../messages.ts';
import type { StudyData } from '../study-data.ts';
import { toAnki } from './anki.ts';
import { bookCard } from './book-card.ts';
import { toCsv } from './csv.ts';
import { orderForReading } from './reading-order.ts';

const elements = {
    title: byId('book-view-title', HTMLElement),
    cards: byId('book-view-cards', HTMLElement),
    /** In a preview: on to the import. */
    import: byId('book-view-import', HTMLAnchorElement),
    print: byId('book-view-print', HTMLButtonElement),
    csv: byId('book-view-csv', HTMLButtonElement),
    anki: byId('book-view-anki', HTMLButtonElement),
};

const EXPORT_THROTTLE_MS = 300;

export class BookView {
    readonly #data: StudyData;
    #cards: readonly DeckCard[] = [];

    constructor(data: StudyData) {
        this.#data = data;
        onClick(elements.print, () => {
            print();
        });
        const exportCsv = throttled(() => {
            this.#export('lernkarten-export.csv', 'text/csv', toCsv);
            showMessage(`${this.#cards.length} Karten als CSV exportiert.`);
        }, EXPORT_THROTTLE_MS);
        onClick(elements.csv, exportCsv);
        const exportAnki = throttled(() => {
            this.#export('lernkarten-anki-export.txt', 'text/plain', toAnki);
            showMessage(`${this.#cards.length} Karten als Anki-Datei exportiert.`);
        }, EXPORT_THROTTLE_MS);
        onClick(elements.anki, exportAnki);
    }

    /** @param importUrl - for a preview: where the deck can be imported */
    show(cards: readonly DeckCard[], title: string, importUrl = ''): void {
        this.#cards = cards;
        elements.title.textContent = title;
        elements.import.href = importUrl || '#';
        setHidden(elements.import, importUrl === '');

        const { progress } = this.#data;
        const { answered, fresh } = orderForReading(cards, (card) => progress.of(card));
        // Within one topic the heading already says where the cards are from.
        const titles = new Set(cards.map(({ deck }) => this.#topicOf(deck)).filter(Boolean));
        const pages = [...answered, ...fresh].map((readCard, index) =>
            bookCard(readCard, {
                place: `Karte ${index + 1} von ${cards.length}`,
                source: titles.size > 1 ? this.#topicOf(readCard.deckCard.deck) : '',
            })
        );
        const separator = make(
            'div',
            'book-section-separator',
            `Noch nicht beantwortet (${fresh.length})`
        );
        const isMixed = answered.length > 0 && fresh.length > 0;
        elements.cards.replaceChildren(
            ...pages.slice(0, answered.length),
            ...(isMixed ? [separator] : []),
            ...pages.slice(answered.length)
        );
    }

    /** A deck of the library that is only previewed was never saved: it has none. */
    #topicOf(deck: string): string {
        const { decks } = this.#data;
        return decks.has(deck) ? decks.titleOf(deck) : '';
    }

    #export(name: string, type: string, convert: (cards: readonly DeckCard[]) => string): void {
        downloadText(name, `${type};charset=utf-8`, convert(this.#cards));
    }
}
