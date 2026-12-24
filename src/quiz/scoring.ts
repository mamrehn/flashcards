/**
 * What an answer is worth, and who is in front.
 *
 * @pure
 */
import type { MatchingLayout } from '../../server/src/protocol.ts';
import { compareChoice, comparePairs, type Comparison, pairKey, shareOf } from '../deck/grading.ts';
import type { Pair } from '../deck/pairing.ts';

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

/** The answer to a matching question travels as one list: [term, assignment, term, …]. */
function pairsOf(flat: readonly number[]): Pair[] {
    return Array.from({ length: Math.floor(flat.length / 2) }, (_, index) => [
        flat[2 * index] ?? 0,
        flat[2 * index + 1] ?? 0,
    ]);
}

/** Each pair of such a list as a key "term:assignment", once. */
export function pairKeys(flat: readonly number[]): Set<string> {
    return new Set(pairsOf(flat).map((pair) => pairKey(pair)));
}

export function compareAnswer(
    { correct, matching }: Solution,
    answer: readonly number[]
): Comparison {
    return matching
        ? comparePairs(pairsOf(correct), pairsOf(answer))
        : compareChoice(correct, answer);
}

/** How much of the question the answer got right, from 0 to 1. */
export function shareOfAnswer(solution: Solution, answer: readonly number[]): number {
    return shareOf(compareAnswer(solution, answer));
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
