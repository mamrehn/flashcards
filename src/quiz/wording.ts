/**
 * The words around the points, the same on the board and on the phones.
 *
 * @pure
 */
import type { MatchingLayout } from '../../server/src/protocol.ts';

/** The letter of an option, so the class can talk about "B". */
export function optionLetter(index: number): string {
    return String.fromCodePoint(65 + index);
}

/** Rounded, with a thin space between the thousands. */
export function formatPoints(points: number): string {
    return Math.round(points).toLocaleString('de-DE').replaceAll('.', '\u{202F}');
}

/** "1 Punkt", "742 Punkte" */
export function pointsText(points: number): string {
    return `${formatPoints(points)} ${Math.round(points) === 1 ? 'Punkt' : 'Punkte'}`;
}

/** "1 Platz nach vorn", "3 Plätze nach vorn" */
export function placesUpText(up: number): string {
    return `${up} ${up === 1 ? 'Platz' : 'Plätze'} nach vorn`;
}

export function questionPosition(index: number, total: number): string {
    return `Frage ${index + 1} von ${total}`;
}

/** Which tiles fit more than once: what nobody can see. Empty for most questions. */
export function reuseNote({ reuseLeft, reuseRight }: MatchingLayout): string {
    if (reuseLeft && reuseRight) return 'Links und rechts passt manches mehrmals.';
    if (reuseLeft) return 'Links passt manches mehrmals.';
    return reuseRight ? 'Rechts passt manches mehrmals.' : '';
}
