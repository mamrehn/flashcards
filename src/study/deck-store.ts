/** The decks saved on this device. */
import type { Card, IdentifyCard } from '../deck/card.ts';
import { isIdentifyCard } from '../deck/card.ts';
import type { Deck } from '../deck/deck.ts';
import { loadSavedDecks, SAVED_DECKS_KEY, type SavedDecks } from '../deck/saved-decks.ts';
import { writeStorage } from '../shared/storage.ts';
import { type DeckCard, parseKey } from './deck-card.ts';
import { askableCards, deckTitle, type Topic, topicsOf } from './topics.ts';

export class DeckStore {
    #decks: SavedDecks = {};

    get all(): SavedDecks {
        return this.#decks;
    }

    get names(): string[] {
        return Object.keys(this.#decks);
    }

    get topics(): Topic[] {
        return topicsOf(this.#decks);
    }

    load(): void {
        try {
            this.#decks = loadSavedDecks();
        } catch (error) {
            console.error('Could not load the decks:', error);
            this.#decks = {};
        }
    }

    has(name: string): boolean {
        return this.get(name) !== undefined;
    }

    get(name: string): Deck | undefined {
        return this.#decks[name];
    }

    /** @returns false when there is no room: then everything stays as it was */
    save(name: string, deck: Deck): boolean {
        return this.replaceAll({ ...this.#decks, [name]: deck });
    }

    remove(names: readonly string[]): void {
        this.#decks = Object.fromEntries(
            Object.entries(this.#decks).filter(([name]) => !names.includes(name))
        );
        writeStorage(SAVED_DECKS_KEY, JSON.stringify(this.#decks));
    }

    /** @returns false when there is no room: then everything stays as it was */
    replaceAll(decks: SavedDecks): boolean {
        if (!writeStorage(SAVED_DECKS_KEY, JSON.stringify(decks))) return false;
        this.#decks = decks;
        return true;
    }

    /** The cards of these decks that can be asked. */
    cardsOf(names: readonly string[]): DeckCard[] {
        return names.flatMap((name) => askableCards(name, this.get(name)));
    }

    /** The card that some progress belongs to, unless it is gone. */
    findCard(key: string): DeckCard | undefined {
        const { deck, question } = parseKey(key) ?? {};
        const card =
            deck === undefined
                ? undefined
                : this.get(deck)?.cards.find((other) => other.question === question);
        return card && deck !== undefined ? { card, deck } : undefined;
    }

    /** The others of the same roster: from them the wrong answers are taken. */
    siblingsOf({ card, deck }: DeckCard<IdentifyCard>): IdentifyCard[] {
        const cards: readonly Card[] = this.get(deck)?.cards ?? [];
        return cards
            .filter((other) => isIdentifyCard(other))
            .filter(({ question }) => question !== card.question);
    }

    titleOf(name: string): string {
        return deckTitle(name, this.get(name));
    }

    /** What the student chose, in their words. */
    titleOfAll(names: readonly string[]): string {
        const titles = [...new Set(names.map((name) => this.titleOf(name)))];
        return titles.length === 1 && titles[0] !== undefined
            ? titles[0]
            : `${titles.length} Decks kombiniert`;
    }

    /**
     * For a list of decks: the title, with the name of the file only when
     * several share the title.
     */
    labelOf(name: string): string {
        const title = this.titleOf(name);
        const isShared = this.names.filter((other) => this.titleOf(other) === title).length > 1;
        return isShared && title !== name ? `${title} – ${name}` : title;
    }

    /** Everything that says what the deck is about, to choose its sign. */
    wordsOf(name: string): string {
        const unit = this.get(name)?.meta?.learningUnit;
        return [this.titleOf(name), name, unit].filter(Boolean).join(' ');
    }
}
