/**
 * What the app knows about one card: how it was answered, how well it sits,
 * and when it is worth asking again.
 *
 * Students repeat their decks intensively in the few days before an exam, so
 * the steps between two repetitions grow from minutes to days, not from days to
 * months. The times only decide the order of the cards; nobody sees them.
 *
 * @pure
 */
import { isPlainObject } from '../../shared/json.ts';
import type { Level } from '../../shared/level.ts';

/** Before the answer: 1 unsure, 2 so-so, 3 sure. */
export type Confidence = 1 | 2 | 3;

export interface CardProgress {
    /** Which of STEP_MINUTES the card has reached. */
    readonly step: number;
    readonly repetitions: number;
    readonly nextReview: Date;
    readonly lastReview?: Date;
    /** The scores from 0 to 1, oldest first. */
    readonly history: readonly number[];
    /** For each answer of the history; null when nobody said how sure they were. */
    readonly confHistory: readonly (Confidence | null)[];
}

export interface GradedAnswer {
    /** How much of the answer was right, from 0 to 1. */
    readonly score: number;
    readonly confidence: Confidence | null;
    /** The student compared the answer by themselves, nobody guessed a tick. */
    readonly isSelfRated: boolean;
}

/** From this score on an answer counts as right. */
export const PASS_SCORE = 0.8;
/** Below this score the card starts over. */
const FAIL_SCORE = 0.5;
/** A little below 1, for thirds that add up. */
const FULL_SCORE = 0.999;

const STEP_MINUTES = [10, 30, 120, 480, 1440, 4320, 10_080] as const;
const LAST_STEP = STEP_MINUTES.length - 1;
/** One day: well enough for an exam within days. */
const FIRM_STEP = 4;
/** From this knowledge on a card sits. */
const SITS_FROM = 0.8;
const MS_PER_MINUTE = 60_000;

const minutesOf = (step: number): number => STEP_MINUTES[step] ?? STEP_MINUTES[0];

interface Schedule {
    readonly step: number;
    readonly waitMinutes: number;
}

/**
 * - all right: two steps ahead, but only if that is confirmed. A single right
 *   tick may have been a guess.
 * - right: one step ahead
 * - partly right: the step stays, the card comes back in half the time
 * - wrong: back to the first step
 */
export function scheduleAfter(step: number, score: number, isConfirmed: boolean): Schedule {
    if (score >= PASS_SCORE) {
        const steps = score >= FULL_SCORE && isConfirmed ? 2 : 1;
        const next = Math.min(step + steps, LAST_STEP);
        return { step: next, waitMinutes: minutesOf(next) };
    }
    return score >= FAIL_SCORE
        ? { step, waitMinutes: Math.max(minutesOf(step) / 2, minutesOf(0)) }
        : { step: 0, waitMinutes: minutesOf(0) };
}

/** The progress of a card after one more answer. */
export function afterAnswer(
    before: CardProgress | undefined,
    { score, confidence, isSelfRated }: GradedAnswer,
    now: Date
): CardProgress {
    const { step: stepBefore = 0, repetitions = 0, history = [], confHistory = [] } = before ?? {};
    const isConfirmed = isSelfRated || (history.at(-1) ?? 0) >= PASS_SCORE;
    const { step, waitMinutes } = scheduleAfter(stepBefore, score, isConfirmed);
    return {
        step,
        repetitions: repetitions + 1,
        nextReview: new Date(now.getTime() + waitMinutes * MS_PER_MINUTE),
        lastReview: now,
        history: [...history, score],
        // Older answers may have no entry: both lists stay in step.
        confHistory: [...history.map((_, index) => confHistory[index] ?? null), confidence],
    };
}

const RECENT_WEIGHTS = [0.6, 0.25, 0.15] as const;
const SCORES_SHARE = 0.7;
/** Written out: 1 - 0.7 is a little more than 0.3. */
const FIRMNESS_SHARE = 0.3;

/**
 * How well a card is known right now, from 0 to 1: how the last answers went
 * (the latest counts most), and how often it was already repeated.
 */
export function knowledgeOf(progress: CardProgress | undefined): number {
    if (!progress || progress.history.length === 0) return 0;
    const recent = progress.history.slice(-RECENT_WEIGHTS.length).toReversed();
    let sum = 0;
    let weights = 0;
    for (const [index, score] of recent.entries()) {
        const weight = RECENT_WEIGHTS[index] ?? 0;
        sum += score * weight;
        weights += weight;
    }
    const firmness = Math.min(progress.step / FIRM_STEP, 1);
    return SCORES_SHARE * (sum / weights) + FIRMNESS_SHARE * firmness;
}

/**
 * How well a card sits: the one measure behind every bar, box and count.
 * @returns null for a card that was never practised
 */
export function levelOf(progress: CardProgress | undefined): Level | null {
    const last = progress?.history.at(-1);
    if (last === undefined) return null;
    if (knowledgeOf(progress) >= SITS_FROM) return 3;
    if (last === 0) return 0;
    return last < PASS_SCORE ? 1 : 2;
}

/** The step for a card from a time when the app counted in days. */
function stepOfInterval(days: number): number {
    if (days <= 1) return FIRM_STEP;
    return days <= 4 ? 5 : LAST_STEP;
}

function parseStep({ step, interval }: Readonly<Record<string, unknown>>): number {
    const isStep = Number.isSafeInteger(step) && Number(step) >= 0 && Number(step) <= LAST_STEP;
    if (isStep) return Number(step);
    return stepOfInterval(Number.isFinite(interval) ? Number(interval) : 0);
}

function parseDate(value: unknown): Date | undefined {
    const date = new Date(typeof value === 'number' ? value : String(value));
    return value === null || value === undefined || Number.isNaN(date.getTime()) ? undefined : date;
}

const isScore = (value: unknown): value is number =>
    typeof value === 'number' && value >= 0 && value <= 1;
const isConfidence = (value: unknown): value is Confidence =>
    typeof value === 'number' && [1, 2, 3].includes(value);

/** From storage or a backup. */
export function parseCardProgress(raw: unknown): CardProgress | null {
    if (!isPlainObject(raw)) return null;
    const { repetitions, history, confHistory } = raw;
    const lastReview = parseDate(raw['lastReview']);
    return {
        step: parseStep(raw),
        repetitions:
            typeof repetitions === 'number' && Number.isFinite(repetitions)
                ? Math.max(0, Math.round(repetitions))
                : 0,
        // An unreadable date means "ask again now", not "never".
        nextReview: parseDate(raw['nextReview']) ?? new Date(0),
        ...(lastReview && { lastReview }),
        history: Array.isArray(history) ? history.filter((score) => isScore(score)) : [],
        confHistory: Array.isArray(confHistory)
            ? confHistory.map((value: unknown) => (isConfidence(value) ? value : null))
            : [],
    };
}
