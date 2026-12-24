/**
 * How a player pairs terms and assignments: tap one, then its partner.
 *
 * @pure
 */
import type { MatchingLayout } from '../../../server/src/protocol.ts';

export type Side = 'left' | 'right';

/** A term and its assignment, as indices of the options. */
export type Pair = readonly [term: number, assignment: number];

interface Tile {
    readonly side: Side;
    readonly index: number;
}

/** The relay takes no more. */
const MAX_PAIRS = 10;

const isSame = (a: Tile | null, b: Tile): boolean => a?.side === b.side && a.index === b.index;

export class Pairing {
    readonly #layout: MatchingLayout;
    readonly #tileCount: number;
    #pairs: readonly Pair[] = [];
    #selected: Tile | null = null;

    /** @param tileCount - terms and assignments together */
    constructor(layout: MatchingLayout, tileCount: number) {
        this.#layout = layout;
        this.#tileCount = tileCount;
    }

    get pairs(): readonly Pair[] {
        return this.#pairs;
    }

    /** As the relay gets it: [term, assignment, term, assignment, …]. */
    get answer(): readonly number[] {
        return this.#pairs.flat();
    }

    get canPairMore(): boolean {
        return (
            this.#pairs.length < MAX_PAIRS &&
            this.loose('left').length > 0 &&
            this.loose('right').length > 0
        );
    }

    /** The tiles of a side that can still be paired. */
    loose(side: Side): number[] {
        const { left, reuseLeft, reuseRight } = this.#layout;
        const isLeft = side === 'left';
        const [start, end] = isLeft ? [0, left] : [left, this.#tileCount];
        const isReused = isLeft ? reuseLeft : reuseRight;
        const used = new Set(this.#pairs.map(([term, assignment]) => (isLeft ? term : assignment)));
        return Array.from({ length: end - start }, (_, offset) => start + offset).filter(
            (index) => isReused || !used.has(index)
        );
    }

    isSelected(side: Side, index: number): boolean {
        return isSame(this.#selected, { side, index });
    }

    /** Selects a tile, or pairs it with the one selected on the other side. */
    pick(side: Side, index: number): void {
        const selected = this.#selected;
        const tile = { side, index };
        if (!selected || selected.side === side) {
            this.#selected = isSame(selected, tile) ? null : tile;
            return;
        }
        this.#selected = null;
        const [term, assignment] =
            side === 'left' ? [index, selected.index] : [selected.index, index];
        const isMade = this.#pairs.some((pair) => pair[0] === term && pair[1] === assignment);
        if (!isMade) this.#pairs = [...this.#pairs, [term, assignment]];
    }

    /** Parts a pair again. */
    unpair(position: number): void {
        this.#pairs = this.#pairs.filter((_, index) => index !== position);
    }
}
