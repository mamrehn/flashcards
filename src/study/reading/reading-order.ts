/**
 * The order in the reading view: what went badly first, then what went well,
 * then what was never answered.
 *
 * @pure
 */
import type { DeckCard } from '../deck-card.ts';
import type { CardProgress } from '../progress/card-progress.ts';

export interface ReadCard {
    readonly deckCard: DeckCard;
    /** The scores from 0 to 1, oldest first. */
    readonly history: readonly number[];
}

export interface ReadingOrder {
    readonly answered: readonly ReadCard[];
    readonly fresh: readonly ReadCard[];
}

const average = (scores: readonly number[]): number =>
    scores.reduce((sum, score) => sum + score, 0) / scores.length;

export function orderForReading(
    cards: readonly DeckCard[],
    progressOf: (card: DeckCard) => CardProgress | undefined
): ReadingOrder {
    const all = cards.map((deckCard) => ({
        deckCard,
        history: progressOf(deckCard)?.history ?? [],
    }));
    return {
        answered: all
            .filter(({ history }) => history.length > 0)
            .toSorted((a, b) => average(a.history) - average(b.history)),
        fresh: all.filter(({ history }) => history.length === 0),
    };
}

const MAX_TRIES = 5;

/** How a card went so far, in words. */
export function describeHistory(history: readonly number[]): string {
    const isPartly = history.some((score) => score > 0 && score < 1);
    if (!isPartly) {
        const right = history.filter((score) => score === 1).length;
        return `${right} von ${history.length} Mal richtig beantwortet`;
    }
    // Partly right answers: the last few as a trend, oldest first.
    const recent = history.slice(-MAX_TRIES).map((score) => `${Math.round(score * 100)} %`);
    if (history.length === 1) return `1 Versuch: ${recent.join('')} richtig`;
    const more = history.length > recent.length ? '… → ' : '';
    return `Letzte Versuche: ${more}${recent.join(' → ')}`;
}
