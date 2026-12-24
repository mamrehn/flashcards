/** The decks saved on this device, as the study app and the library read them. */
import { isPlainObject, parseJson } from '../shared/json.ts';
import { type Deck, parseDeckMeta } from './deck.ts';
import { parseStoredCards } from './parse-card.ts';

export const SAVED_DECKS_KEY = 'flashcardDecks';

export type SavedDecks = Readonly<Record<string, Deck>>;

export function parseStoredDeck(raw: unknown): Deck | null {
    if (!isPlainObject(raw) || !Array.isArray(raw['cards'])) return null;
    const cards = parseStoredCards(raw['cards']);
    const meta = parseDeckMeta(raw['meta']);
    return meta ? { cards, meta } : { cards };
}

/**
 * Decks saved by an older version may hold values that are now tidied up on
 * import; a single one of them used to break the deck list on every visit.
 */
export function parseSavedDecks(value: unknown): Record<string, Deck> {
    return isPlainObject(value)
        ? Object.fromEntries(
              Object.entries(value)
                  .map(([name, raw]) => [name, parseStoredDeck(raw)] as const)
                  .filter((entry): entry is [string, Deck] => entry[1] !== null)
          )
        : {};
}

/** Throws when the browser forbids storage. */
export function loadSavedDecks(): Record<string, Deck> {
    return parseSavedDecks(parseJson(localStorage.getItem(SAVED_DECKS_KEY) ?? '{}'));
}
