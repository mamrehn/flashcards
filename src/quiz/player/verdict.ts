/**
 * What the phone says about an answer.
 *
 * @pure
 */
import { compareAnswer, type Solution } from '../scoring.ts';

export type Verdict = 'correct' | 'partial' | 'incorrect' | 'none';

/** "Noch nicht richtig" names the step that is left. */
export const VERDICT_WORDS: Readonly<Record<Verdict, string>> = {
    correct: 'Richtig!',
    partial: 'Teilweise richtig',
    incorrect: 'Noch nicht richtig',
    none: 'Keine Antwort',
};

export function verdictOn(solution: Solution, answer: readonly number[]): Verdict {
    const { right, chosen, found } = compareAnswer(solution, answer);
    if (chosen.size === 0) return 'none';
    if (found === 0) return 'incorrect';
    return found === right.size && found === chosen.size ? 'correct' : 'partial';
}

const NUMBER_WORDS = ['drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn'] as const;

/** All right answers of a question in words: "Beide", "Alle drei". */
function allOf(count: number): string {
    return count === 2 ? 'Beide' : `Alle ${NUMBER_WORDS[count - 3] ?? count}`;
}

/**
 * The line under the verdict, which also leads over to the list below. It
 * counts out of all that is right or chosen, like the points: a tick too many
 * shows, so the count is only full when the answer is perfect.
 */
export function verdictLine(solution: Solution, answer: readonly number[]): string {
    const { right, chosen, found } = compareAnswer(solution, answer);
    const isMatching = solution.matching !== null;
    switch (verdictOn(solution, answer)) {
        case 'correct': {
            if (right.size === 1) return '';
            return `${allOf(right.size)} ${isMatching ? 'Paare richtig' : 'richtig ausgewählt'}.`;
        }
        case 'partial': {
            return isMatching
                ? `${found} von ${Math.max(right.size, chosen.size)} Paaren richtig`
                : `${found} von ${right.size + chosen.size - found} richtig ausgewählt`;
        }
        default: {
            return right.size === 1 ? 'Richtig ist' : 'Richtig sind';
        }
    }
}
