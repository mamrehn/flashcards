/**
 * Deals a matching card: which tiles lie on the table, and which belong
 * together. The same in the study app and in the live quiz.
 *
 * @pure
 */
import { shuffled } from '../shared/random.ts';
import type { MatchingCard, MatchingPair } from './card.ts';
import type { Pair } from './pairing.ts';

type RealPair = MatchingPair & { readonly left: string };

/** The terms, each once, in the order of the card. A distractor has none. */
export function termsOf({ pairs }: MatchingCard): string[] {
    return [...new Set(pairs.map(({ left }) => left).filter((left) => left !== null))];
}

/** What can be assigned, each once, distractors included. */
export function assignmentsOf({ pairs }: MatchingCard): string[] {
    return [...new Set(pairs.map(({ right }) => right))];
}

/** The pairs that are right, each once. */
export function realPairsOf({ pairs }: MatchingCard): RealPair[] {
    const real = pairs.filter((pair): pair is RealPair => pair.left !== null);
    return [
        ...new Map(real.map((pair) => [JSON.stringify([pair.left, pair.right]), pair])).values(),
    ];
}

export interface MatchingDeal {
    /** The terms in the order of the card, then the assignments, shuffled. */
    readonly tiles: readonly string[];
    /** How many of the tiles are terms. */
    readonly left: number;
    readonly solution: readonly Pair[];
    /** Whether a term has more than one right assignment. */
    readonly reuseLeft: boolean;
    readonly reuseRight: boolean;
}

const hasRepeats = (items: readonly unknown[]): boolean => new Set(items).size < items.length;

export function dealMatching(card: MatchingCard): MatchingDeal {
    const terms = termsOf(card);
    const assignments = shuffled(assignmentsOf(card));
    const pairs = realPairsOf(card);
    return {
        tiles: [...terms, ...assignments],
        left: terms.length,
        solution: pairs.map(({ left, right }) => [
            terms.indexOf(left),
            terms.length + assignments.indexOf(right),
        ]),
        reuseLeft: hasRepeats(pairs.map(({ left }) => left)),
        reuseRight: hasRepeats(pairs.map(({ right }) => right)),
    };
}
