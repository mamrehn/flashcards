/**
 * The decks in a file that someone has chosen or that the library offers.
 *
 * @pure
 */
import type { Card } from '../../deck/card.ts';
import { type JsonFile, MANIFEST_FILE } from '../../deck/deck-files.ts';
import { type Deck, type DeckMeta, parseDeckMeta } from '../../deck/deck.ts';
import { parseDeckCards } from '../../deck/parse-card.ts';
import { isPlainObject } from '../../shared/json.ts';
import { cardCount } from '../wording.ts';

export interface FoundDeck {
    readonly name: string;
    readonly deck: Deck;
    /** Cards of the file that can't be used, or that are in it twice. */
    readonly skipped: number;
}

export interface FoundDecks {
    readonly decks: readonly FoundDeck[];
    /** Files without a usable card. */
    readonly failed: number;
}

const metaOf = (content: unknown): DeckMeta | null =>
    isPlainObject(content) ? parseDeckMeta(content['meta']) : null;

/** How many cards a file has, usable or not. */
export function givenCards(content: unknown): number {
    return isPlainObject(content) && Array.isArray(content['cards']) ? content['cards'].length : 0;
}

const nameOf = (file: string): string => file.replace(/\.json$/i, '');

/**
 * @param fallback - what the decks are about, when neither they nor the
 *     manifest of their archive say so
 */
export function findDecks(files: readonly JsonFile[], fallback: DeckMeta | null): FoundDecks {
    const isManifest = ({ name }: JsonFile): boolean => name === MANIFEST_FILE;
    const shared = metaOf(files.find((file) => isManifest(file))?.content) ?? fallback;
    const read = files
        .filter((file) => !isManifest(file))
        .map(({ name, content }) => {
            const cards: readonly Card[] = parseDeckCards(content);
            const meta = metaOf(content) ?? shared;
            return {
                name: nameOf(name),
                deck: meta ? { cards, meta } : { cards },
                skipped: givenCards(content) - cards.length,
            };
        });
    const decks = read.filter(({ deck }) => deck.cards.length > 0);
    return { decks, failed: read.length - decks.length };
}

/** @returns '' when all cards could be used */
export function describeSkipped(decks: readonly FoundDeck[]): string {
    const skipped = decks.reduce((sum, deck) => sum + deck.skipped, 0);
    return skipped === 0 ? '' : `${cardCount(skipped)} ausgelassen (unvollständig oder doppelt).`;
}
