/**
 * In which order the cards are asked. Nothing is left out, as students go
 * through whole decks again and again before an exam. But the time goes first
 * where it pays off most.
 *
 * @pure
 */
import { shuffled } from '../../shared/random.ts';
import type { DeckCard } from '../deck-card.ts';
import { type CardProgress, knowledgeOf } from '../progress/card-progress.ts';

/** In this order: worth repeating now, never seen, everything else. */
type Turn = 'again' | 'fresh' | 'later';
const TURNS: readonly Turn[] = ['again', 'fresh', 'later'];

interface Ranked {
    readonly card: DeckCard;
    readonly turn: Turn;
    /** Within a turn, the lowest comes first. */
    readonly value: number;
}

function rank(card: DeckCard, progress: CardProgress | undefined, now: Date): Ranked {
    if (!progress || progress.history.length === 0) return { card, turn: 'fresh', value: 0 };
    return progress.nextReview <= now
        ? { card, turn: 'again', value: knowledgeOf(progress) }
        : { card, turn: 'later', value: progress.nextReview.getTime() };
}

/** Only the order is said, never when a card is due. */
function describe(again: number, fresh: number): string {
    const repeated = again === 1 ? 'eine Karte zum Wiederholen' : `${again} Karten zum Wiederholen`;
    const added = fresh === 1 ? 'eine neue' : `${fresh} neue`;
    if (again === 0) return `${added} ${fresh === 1 ? 'Karte' : 'Karten'}`;
    return fresh === 0 ? repeated : `${repeated} und ${added}`;
}

export interface RoundOrder {
    readonly cards: readonly DeckCard[];
    /** What comes first; empty when all cards are of the same kind. */
    readonly note: string;
}

/** @param progressOf - what is known about a card */
export function orderRound(
    cards: readonly DeckCard[],
    progressOf: (card: DeckCard) => CardProgress | undefined,
    now: Date
): RoundOrder {
    // Sorting keeps the shuffled order among equals.
    const ranked = shuffled(cards)
        .map((card) => rank(card, progressOf(card), now))
        .toSorted((a, b) => TURNS.indexOf(a.turn) - TURNS.indexOf(b.turn) || a.value - b.value);
    const again = ranked.filter(({ turn }) => turn === 'again').length;
    const fresh = ranked.filter(({ turn }) => turn === 'fresh').length;
    const isMixed = again + fresh > 0 && again + fresh < ranked.length;
    return {
        cards: ranked.map(({ card }) => card),
        note: isMixed ? `Zuerst ${describe(again, fresh)}, dann der Rest.` : '',
    };
}
