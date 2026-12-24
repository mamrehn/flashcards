/**
 * A card together with the deck it is saved in: its progress belongs to both.
 *
 * @pure
 */
import type { Card } from '../deck/card.ts';

export interface DeckCard<C extends Card = Card> {
    readonly card: C;
    /** The name under which the deck is saved. */
    readonly deck: string;
}

const SEPARATOR = '|||';

/** Under this key the progress of a card is saved. */
export function progressKey(deck: string, question: string): string {
    return `${deck}${SEPARATOR}${question}`;
}

export function keyOf({ deck, card }: DeckCard): string {
    return progressKey(deck, card.question);
}

/** @returns undefined for anything that is no key */
export function parseKey(key: string): { deck: string; question: string } | undefined {
    const [deck, ...question] = key.split(SEPARATOR);
    return deck === undefined || question.length === 0
        ? undefined
        : { deck, question: question.join(SEPARATOR) };
}
