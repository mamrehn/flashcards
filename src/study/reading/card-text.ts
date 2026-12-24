/**
 * What the exports of the reading view have in common.
 *
 * @pure
 */
import type { MatchingPair } from '../../deck/card.ts';

/** "Deutschland → Berlin"; a distractor belongs to nothing. */
export function pairLine({ left, right }: MatchingPair): string {
    return left === null ? `(passt zu keinem) ${right}` : `${left} → ${right}`;
}
