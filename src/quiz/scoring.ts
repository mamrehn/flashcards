/**
 * What an answer is worth, and who is in front.
 *
 * @pure
 */
import type { MatchingLayout } from '../../server/src/protocol.ts';

/** The solution of a question that is asked live. */
export interface Solution {
    /** Indices of the right options; for matching the pairs, see pairKeys. */
    readonly correct: readonly number[];
    /** Null for multiple choice. */
    readonly matching: MatchingLayout | null;
}

const FIRST_POINTS = 100;
const LAST_POINTS = 300;
/** Of the points of the question, for an answer without any delay. */
const SPEED_BONUS = 0.5;

/**
 * The answer to a matching question travels as one list, [term, assignment,
 * term, assignment, …]. Here each pair is a key "term:assignment", once.
 */
export function pairKeys(flat: readonly number[]): Set<string> {
    const keys = new Set<string>();
    for (let index = 0; index + 1 < flat.length; index += 2) {
        keys.add(`${flat[index]}:${flat[index + 1]}`);
    }
    return keys;
}

/** An answer beside its solution: options as numbers, or pairs as keys. */
export interface Comparison {
    readonly right: ReadonlySet<number | string>;
    readonly chosen: ReadonlySet<number | string>;
    /** How many of the right ones were chosen. */
    readonly found: number;
}

export function compareAnswer(
    { correct, matching }: Solution,
    answer: readonly number[]
): Comparison {
    const items = (flat: readonly number[]): Set<number | string> =>
        new Set<number | string>(matching ? pairKeys(flat) : flat);
    const right = items(correct);
    const chosen = items(answer);
    const found = [...right].filter((item) => chosen.has(item)).length;
    return { right, chosen, found };
}

/**
 * How much of the question the answer got right, from 0 to 1.
 *
 * Multiple choice counts the right ones out of all that is right or chosen, as
 * the study app does: one right and one wrong option for a single right one is
 * a half, so ticking more never pays off on average. Matching counts the right
 * pairs out of those needed, or out of those made when there are more: linking
 * everything with everything does not collect the points either.
 */
export function shareOfAnswer(solution: Solution, answer: readonly number[]): number {
    const { right, chosen, found } = compareAnswer(solution, answer);
    if (right.size === 0) return 0;
    return (
        found /
        (solution.matching ? Math.max(right.size, chosen.size) : right.size + chosen.size - found)
    );
}

/** The later a question comes, the more it is worth. */
export function questionPoints(index: number, count: number): number {
    return count < 2
        ? FIRST_POINTS
        : FIRST_POINTS + (index * (LAST_POINTS - FIRST_POINTS)) / (count - 1);
}

interface TimedAnswer {
    readonly share: number;
    /** See questionPoints. */
    readonly points: number;
    /** The time for the question. */
    readonly seconds: number;
    /** Null when nobody knows: then there is no bonus. */
    readonly secondsTaken: number | null;
}

/** The points for an answer, with the bonus for speed. */
export function answerPoints({ share, points, seconds, secondsTaken }: TimedAnswer): number {
    const taken = Math.min(Math.max(secondsTaken ?? seconds, 0), seconds);
    const bonus = ((seconds - taken) / seconds) * points * SPEED_BONUS;
    return share * (points + bonus);
}

/**
 * The places of a ranking, shared on a tie (1, 1, 3). What counts are the
 * rounded points that everybody sees.
 * @param scores - highest first
 */
export function competitionRanks(scores: readonly number[]): number[] {
    const shown = scores.map((score) => Math.round(score));
    return shown.map((score) => shown.indexOf(score) + 1);
}
