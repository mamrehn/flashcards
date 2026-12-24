/**
 * How well something sits: new, shaky, almost, settled.
 *
 * @pure
 */
export type Level = 0 | 1 | 2 | 3;

/** Where most things count as settled, in percent. */
const SETTLED_FROM = 85;

/**
 * The level that a share of right answers stands for, the same in the study app
 * and the quiz.
 */
export function levelOfPercent(percent: number, settledFrom = SETTLED_FROM): Level {
    if (percent >= settledFrom) return 3;
    if (percent >= 60) return 2;
    return percent >= 30 ? 1 : 0;
}
