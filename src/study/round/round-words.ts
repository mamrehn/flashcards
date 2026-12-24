/**
 * What is said at the end of a round.
 *
 * @pure
 */
import type { LevelCount } from '../progress/knowledge.ts';
import { cardCount } from '../wording.ts';

/** @param sittingBefore - how many of the cards sat before the round */
export function describeRound({ levels, total }: LevelCount, sittingBefore: number): string {
    const sitting = levels[3];
    const more = sitting - sittingBefore;
    const gain = more > 0 && sittingBefore > 0 ? `, ${more} mehr als vor der Runde` : '';
    if (sitting === total) {
        return total === 1 ? 'Diese Karte sitzt.' : `Alle ${total} Karten sitzen${gain}.`;
    }
    const start =
        sitting === 0
            ? `${cardCount(total)} geübt.`
            : `${sitting} von ${total} Karten sitzen${gain}.`;
    return `${start} Was wackelt, kommt beim nächsten Mal zuerst.`;
}
