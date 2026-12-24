/**
 * How much of an answer is right. The same in the study app and in the quiz.
 *
 * @pure
 */
import type { Pair } from './pairing.ts';

/** An answer beside its solution: options as numbers, or pairs as keys. */
export interface Comparison {
    readonly right: ReadonlySet<number | string>;
    readonly chosen: ReadonlySet<number | string>;
    /** How many of the right ones were chosen. */
    readonly found: number;
    /** What `found` is counted out of. It is only full when the answer is perfect. */
    readonly outOf: number;
}

type Items = ReadonlySet<number | string>;

const countFound = (right: Items, chosen: Items): number =>
    [...right].filter((item) => chosen.has(item)).length;

/**
 * Multiple choice counts out of all that is right or chosen: one right and one
 * wrong option for a single right one is a half, so ticking more never pays off
 * on average.
 */
export function compareChoice(correct: readonly number[], answer: readonly number[]): Comparison {
    const right = new Set(correct);
    const chosen = new Set(answer);
    const found = countFound(right, chosen);
    return { right, chosen, found, outOf: right.size + chosen.size - found };
}

export const pairKey = ([term, assignment]: Pair): string => `${term}:${assignment}`;

/**
 * Matching counts out of the pairs needed, or out of those made when there are
 * more: linking everything with everything does not pay off either.
 */
export function comparePairs(solution: readonly Pair[], answer: readonly Pair[]): Comparison {
    const right = new Set(solution.map((pair) => pairKey(pair)));
    const chosen = new Set(answer.map((pair) => pairKey(pair)));
    return {
        right,
        chosen,
        found: countFound(right, chosen),
        outOf: Math.max(right.size, chosen.size),
    };
}

/** From 0 to 1. */
export function shareOf({ right, found, outOf }: Comparison): number {
    return right.size === 0 ? 0 : found / outOf;
}
