/** Every term with its right partner, in the same columns as the tiles before. */
import type { MatchingDeal } from '../../../deck/matching.ts';
import type { Pair } from '../../../deck/pairing.ts';
import { byId, make, setHidden } from '../../../shared/dom.ts';
import { rightMark, wrongMark } from '../../../shared/icons.ts';
import { missedMark } from '../choice/choice-result.ts';

const container = byId('matching-result-container', HTMLElement);

/** A choice of this length fits beside the right one. */
const SHORT_CHOICE = 24;

interface ResultRow {
    /** `missed`: one more right pair. */
    readonly kind: 'correct' | 'incorrect' | 'missed';
    readonly term: string;
    readonly assignment: string;
    readonly note: string;
}

const MARKS: Readonly<Record<ResultRow['kind'], () => HTMLSpanElement>> = {
    correct: () => rightMark(28),
    incorrect: () => wrongMark(28),
    missed: missedMark,
};

function resultRow({ kind, term, assignment, note }: ResultRow): HTMLDivElement {
    const right = make('div', 'match-tile match-right', assignment);
    if (note) right.append(make('small', '', note));
    return make(
        'div',
        `matching-result-pair ${kind}`,
        make('div', 'match-tile match-left', term),
        make('div', 'match-joint', MARKS[kind]()),
        right
    );
}

/** The rows of one term. A wrong choice is named beside the partner it missed. */
function rowsOf(
    term: string,
    wanted: readonly string[],
    chosen: readonly string[]
): readonly ResultRow[] {
    const wrong = chosen.filter((choice) => !wanted.includes(choice));
    const missed = wanted.filter((assignment) => !chosen.includes(assignment));
    const rowFor = (assignment: string): ResultRow => {
        if (chosen.includes(assignment)) return { kind: 'correct', term, assignment, note: '' };
        const instead = wrong[missed.indexOf(assignment)];
        if (instead === undefined)
            return { kind: 'missed', term, assignment, note: 'auch richtig' };
        const note =
            instead.length <= SHORT_CHOICE ? `deine Wahl: ${instead}` : 'deine Wahl war anders';
        return { kind: 'incorrect', term, assignment, note };
    };
    return [
        ...wanted.map((assignment) => rowFor(assignment)),
        ...wrong.slice(missed.length).map((assignment): ResultRow => {
            return { kind: 'incorrect', term, assignment, note: 'deine Wahl, kein Paar' };
        }),
    ];
}

/** @param front - its column widths are taken over */
export function showMatchingResult(
    { tiles, left, solution }: MatchingDeal,
    pairs: readonly Pair[],
    front: HTMLElement
): void {
    for (const name of ['long-right', 'long-left']) {
        container.classList.toggle(name, front.classList.contains(name));
    }
    const partnersOf = (term: number, all: readonly Pair[]): string[] =>
        all.filter((pair) => pair[0] === term).map(([, assignment]) => tiles[assignment] ?? '');
    const rows = tiles
        .slice(0, left)
        .flatMap((text, term) => rowsOf(text, partnersOf(term, solution), partnersOf(term, pairs)));
    container.replaceChildren(...rows.map((row) => resultRow(row)));
    setHidden(container, false);
}
