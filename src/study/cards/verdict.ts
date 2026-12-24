/** The outcome in words, with its sign, on the back of the card. */
import { byId, make, setHidden } from '../../shared/dom.ts';
import { levelMark, solvedMark } from '../../shared/icons.ts';
import type { Result } from './exercise.ts';

/** The celebration starts from here. */
export const verdict = byId('answer-verdict', HTMLElement);
const note = byId('calibration-cue', HTMLElement);

const MARK_PX = 30;
/** A little below 1, for thirds that add up. */
const FULL_SCORE = 0.999;

/**
 * Right after a mistake, the magnifier comes back with a tick in its lens.
 * Wrong is a magnifier too, in a quiet colour: look here again, the card
 * simply comes back.
 */
function piecesOf({ score, detail }: Result, wasWrongBefore: boolean): readonly HTMLElement[] {
    if (score >= FULL_SCORE) {
        return wasWrongBefore
            ? [solvedMark(), make('strong', '', 'Fehler behoben!')]
            : [levelMark(3, MARK_PX, 'check'), make('strong', '', 'Richtig')];
    }
    if (score === 0)
        return [levelMark(0, MARK_PX, 'lens'), make('strong', '', 'Noch nicht richtig')];
    return [
        levelMark(1, MARK_PX),
        make('strong', '', 'Teilweise richtig'),
        make('span', 'answer-verdict-detail', detail),
    ];
}

/** @param wasWrongBefore - the last time this card was asked */
export function showVerdict(result: Result, wasWrongBefore: boolean): void {
    verdict.replaceChildren(...piecesOf(result, wasWrongBefore));
    setHidden(verdict, false);
}

/** Below the verdict it refers to. */
export function showVerdictNote(text: string): void {
    note.textContent = text;
    note.hidden = text === '';
}

export function clearVerdict(): void {
    verdict.replaceChildren();
    setHidden(verdict, true);
    showVerdictNote('');
}

/**
 * Draws the tick into the lens.
 * @returns whether there is one to draw
 */
export function drawSolvedTick(): boolean {
    const mark = verdict.querySelector('.solved-mark');
    mark?.classList.add('draw');
    return mark !== null;
}
