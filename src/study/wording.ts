/**
 * Numbers as they stand on the page.
 *
 * @pure
 */

export function cardCount(count: number): string {
    return count === 1 ? '1 Karte' : `${count} Karten`;
}

/** With one decimal, where answers count in part: "7,5". */
export function formatScore(score: number): string {
    return score.toLocaleString('de-DE', { maximumFractionDigits: 1, useGrouping: false });
}
