/**
 * Students can say by themselves how well a card sits.
 *
 * @pure
 */
import type { Level } from '../../shared/level.ts';
import { type CardProgress, scheduleAfter } from './card-progress.ts';

/** The score of the answers that lead to each level. */
const SCORES = [0, 0.6, 0.85, 1] as const satisfies Record<Level, number>;
/** So many recent answers decide about the level. */
const DECISIVE_ANSWERS = 3;
const MS_PER_MINUTE = 60_000;

/**
 * The level follows from the answers, so filing a card under another one
 * counts like the last three answers rated that way.
 */
export function filedUnder(progress: CardProgress, level: Level, now: Date): CardProgress {
    const score = SCORES[level];
    const { step, waitMinutes } = scheduleAfter(0, score, true);
    const history = [...progress.history, ...Array.from({ length: DECISIVE_ANSWERS }, () => score)];
    return {
        ...progress,
        step,
        nextReview: new Date(now.getTime() + waitMinutes * MS_PER_MINUTE),
        history,
        // Nobody was asked how sure they are.
        confHistory: history.map((_, index) => progress.confHistory[index] ?? null),
    };
}
