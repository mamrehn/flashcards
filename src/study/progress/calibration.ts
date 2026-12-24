/**
 * How well students know what they know: how sure they were, beside how it went.
 *
 * @pure
 */
import { type CardProgress, type Confidence, PASS_SCORE } from './card-progress.ts';

export interface Estimate {
    readonly confidence: Confidence;
    readonly score: number;
}

/** "Unsure" expects nothing, "sure" everything. */
const expected = (confidence: Confidence): number => (confidence - 1) / 2;

const average = (values: readonly number[]): number =>
    values.reduce((sum, value) => sum + value, 0) / values.length;

export interface ConfidenceResult {
    readonly confidence: Confidence;
    readonly count: number;
    /** How much was right, in percent; null without answers. */
    readonly accuracy: number | null;
}

export interface Calibration {
    /** How close the estimates came, in percent; null without any. */
    readonly percent: number | null;
    readonly count: number;
    readonly byConfidence: readonly ConfidenceResult[];
}

function estimatesOf({ history, confHistory }: CardProgress): Estimate[] {
    return confHistory
        .map((confidence, index) => ({ confidence, score: history[index] ?? 0 }))
        .filter((estimate): estimate is Estimate => estimate.confidence !== null);
}

export function calibrationOf(list: readonly CardProgress[]): Calibration {
    const estimates = list.flatMap((progress) => estimatesOf(progress));
    const errors = estimates.map(({ confidence, score }) => Math.abs(expected(confidence) - score));
    return {
        percent: errors.length > 0 ? Math.round((1 - average(errors)) * 100) : null,
        count: estimates.length,
        byConfidence: ([1, 2, 3] as const).map((confidence) => {
            const scores = estimates
                .filter((estimate) => estimate.confidence === confidence)
                .map(({ score }) => score);
            return {
                confidence,
                count: scores.length,
                accuracy: scores.length > 0 ? Math.round(average(scores) * 100) : null,
            };
        }),
    };
}

/** From here on, estimate and result are apart. */
const NOTABLE_GAP = 0.15;

function judge(estimates: readonly Estimate[]): string {
    const gap =
        average(estimates.map(({ confidence }) => expected(confidence))) -
        average(estimates.map(({ score }) => score));
    if (gap > NOTABLE_GAP) {
        return '„Sicher“ war öfter eine Überraschung: Schau dir diese Karten noch einmal an.';
    }
    return gap < -NOTABLE_GAP
        ? 'Du bist strenger zu dir als nötig.'
        : 'Deine Einschätzung passt gut.';
}

/** How well the estimates of a round matched, in a sentence or two. */
export function describeEstimates(estimates: readonly Estimate[]): string {
    if (estimates.length === 0) return '';
    const sure = estimates.filter(({ confidence }) => confidence === 3);
    if (sure.length === 0) return judge(estimates);
    const right = sure.filter(({ score }) => score >= PASS_SCORE).length;
    return `Bei „Sicher“ lagst du ${right} von ${sure.length} Mal richtig. ${judge(estimates)}`;
}

/** Next to a result, only when it was a surprise: that is worth a thought. */
export function surpriseNote({ confidence, score }: Estimate): string {
    const isRight = score >= PASS_SCORE;
    if (confidence === 3 && !isRight) {
        return 'Gut, dass das jetzt auffällt. Die Karte kommt früher wieder.';
    }
    return confidence === 1 && isRight ? 'Besser als gedacht!' : '';
}
