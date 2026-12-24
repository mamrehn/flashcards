/**
 * How terms and assignments are paired: pick one, then its partner. The same
 * in the study app and on the phones of the live quiz.
 *
 * @pure
 */
export type Side = 'left' | 'right';

/** A term and its assignment, as indices of the tiles. */
export type Pair = readonly [term: number, assignment: number];

export interface PairingRules {
    /** How many of the tiles are terms: they come first. */
    readonly left: number;
    /** Terms and assignments together. */
    readonly tileCount: number;
    /** Whether a term takes more than one assignment: then its column stays complete. */
    readonly reuseLeft: boolean;
    readonly reuseRight: boolean;
    readonly maxPairs?: number;
}

interface Tile {
    readonly side: Side;
    readonly index: number;
}

const isSame = (a: Tile | null, b: Tile): boolean => a?.side === b.side && a.index === b.index;

export class Pairing {
    readonly #rules: PairingRules;
    #pairs: readonly Pair[] = [];
    #selected: Tile | null = null;

    constructor(rules: PairingRules) {
        this.#rules = rules;
    }

    get pairs(): readonly Pair[] {
        return this.#pairs;
    }

    get selected(): Tile | null {
        return this.#selected;
    }

    get canPairMore(): boolean {
        const { maxPairs = Infinity } = this.#rules;
        return (
            this.#pairs.length < maxPairs &&
            this.loose('left').length > 0 &&
            this.loose('right').length > 0
        );
    }

    /** The tiles of a side that can still be paired, in their first order. */
    loose(side: Side): number[] {
        const { left, tileCount, reuseLeft, reuseRight } = this.#rules;
        const isLeft = side === 'left';
        const [start, end] = isLeft ? [0, left] : [left, tileCount];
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
        } else if (side === 'left') {
            this.link([index, selected.index]);
        } else {
            this.link([selected.index, index]);
        }
    }

    clearSelection(): void {
        this.#selected = null;
    }

    has([term, assignment]: Pair): boolean {
        return this.#pairs.some((pair) => pair[0] === term && pair[1] === assignment);
    }

    /** Makes a pair, unless there is that one already. */
    link(pair: Pair): void {
        this.#selected = null;
        if (!this.has(pair)) this.#pairs = [...this.#pairs, pair];
    }

    /** Parts a pair again. */
    unpair(pair: Pair): void {
        this.#pairs = this.#pairs.filter(([term, assignment]) => {
            return term !== pair[0] || assignment !== pair[1];
        });
    }
}
