import { make } from '../../../shared/dom.ts';
import type { Calibration, ConfidenceResult } from '../../progress/calibration.ts';
import type { Confidence } from '../../progress/card-progress.ts';
import { emptyNote } from './pieces.ts';

const WORDS: Readonly<Record<Confidence, string>> = { 1: 'Unsicher', 2: 'Mittel', 3: 'Sicher' };
/** So many answers say something about a student. */
const MIN_ANSWERS = 5;

function line({ confidence, accuracy }: ConfidenceResult): HTMLElement {
    const fill = make('span', 'reliability-fill');
    fill.style.width = `${accuracy ?? 0}%`;
    return make(
        'div',
        'reliability-row',
        make('span', 'reliability-label', WORDS[confidence]),
        make('span', 'reliability-bar', fill),
        make('span', 'reliability-val', `${accuracy ?? 0} % richtig`)
    );
}

function summary({ confidence, count, accuracy }: ConfidenceResult): HTMLElement[] {
    if (confidence !== 3 || count < MIN_ANSWERS) return [];
    const right = make('strong', '', `${Math.round((accuracy ?? 0) / 10)} von 10`);
    return [
        make(
            'p',
            'reliability-summary',
            'Wenn du „Sicher“ sagst, stimmt es in ',
            right,
            ' Fällen.'
        ),
    ];
}

/**
 * How often "Unsicher", "Mittel" and "Sicher" turned out right.
 * @param isAsked - whether the question is switched on
 */
export function selfAssessment(
    { count, byConfidence }: Calibration,
    isAsked: boolean
): readonly HTMLElement[] {
    if (count === 0) {
        const start = isAsked
            ? 'Tippe vor dem Aufdecken auf „Unsicher“, „Mittel“ oder „Sicher“.'
            : 'Schalte in der Deck-Auswahl die Frage „Wie sicher bist du?“ ein.';
        return [emptyNote(`${start} Dann siehst du hier, wie gut du dich selbst kennst.`)];
    }
    const given = byConfidence.filter((result) => result.count > 0);
    return [...given.map((result) => line(result)), ...given.flatMap((result) => summary(result))];
}
