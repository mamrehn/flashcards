/** Texts of this length need more than their half of the width. */
const LONG_TEXT = 24;

function isMuchLonger(length: number, other: number): boolean {
    return length > LONG_TEXT && length > other * 1.5;
}

/**
 * Gives the side with the long texts the wider one of two columns.
 * @param left - the length of its longest text
 * @param right - the same for the other column
 */
export function widenColumn(element: HTMLElement, left: number, right: number): void {
    element.classList.toggle('long-left', isMuchLonger(left, right));
    element.classList.toggle('long-right', isMuchLonger(right, left));
}
