/**
 * The order in which made pairs are shown. A tile that is part of several
 * pairs stands once and spans their rows, so pairs that share a tile have to
 * lie next to each other.
 *
 * @pure
 */
import type { Pair } from '../../../deck/pairing.ts';

const sharesTile = (a: Pair, b: Pair): boolean => a[0] === b[0] || a[1] === b[1];

/** Pairs that hang together, directly or through others, are one group. */
function connectedGroups(pairs: readonly Pair[]): Pair[][] {
    const groups: Pair[][] = [];
    for (const pair of pairs) {
        const linked = groups.filter((group) => group.some((other) => sharesTile(other, pair)));
        const merged = [...linked.flat(), pair];
        const first = groups.findIndex((group) => linked.includes(group));
        if (first === -1) {
            groups.push(merged);
            continue;
        }
        groups[first] = merged;
        for (const group of linked.slice(1)) groups.splice(groups.indexOf(group), 1);
    }
    return groups.map((group) => pairs.filter((pair) => group.includes(pair)));
}

/** How many pairs a tile still has. */
class Degrees {
    readonly #terms = new Map<number, number>();
    readonly #assignments = new Map<number, number>();

    constructor(pairs: readonly Pair[]) {
        for (const pair of pairs) this.#add(pair, 1);
    }

    ofTerm([term]: Pair): number {
        return this.#terms.get(term) ?? 0;
    }

    ofAssignment([, assignment]: Pair): number {
        return this.#assignments.get(assignment) ?? 0;
    }

    /** Whether one of its tiles belongs to no other pair. */
    isEnd(pair: Pair): boolean {
        return this.ofTerm(pair) === 1 || this.ofAssignment(pair) === 1;
    }

    remove(pair: Pair): void {
        this.#add(pair, -1);
    }

    #add(pair: Pair, change: number): void {
        this.#terms.set(pair[0], this.ofTerm(pair) + change);
        this.#assignments.set(pair[1], this.ofAssignment(pair) + change);
    }
}

function lowest(pairs: readonly Pair[], degreeOf: (pair: Pair) => number): Pair | undefined {
    const least = Math.min(...pairs.map((pair) => degreeOf(pair)));
    return pairs.find((pair) => degreeOf(pair) === least);
}

/**
 * A chain: it starts at an end, goes on with the same term and then with the
 * same assignment. A tile that is shared comes last, so its rows touch. For
 * some groups (circles) this can't work out; then a tile stands twice.
 */
function chain(group: readonly Pair[]): Pair[] {
    const degrees = new Degrees(group);
    const rows: Pair[] = [];
    let rest = group;
    while (rest.length > 0) {
        const previous = rows.at(-1);
        const sameTerm = rest.filter(([term]) => term === previous?.[0]);
        const sameAssignment = rest.filter(([, assignment]) => assignment === previous?.[1]);
        const next =
            lowest(sameTerm, (pair) => degrees.ofAssignment(pair)) ??
            lowest(sameAssignment, (pair) => degrees.ofTerm(pair)) ??
            rest.find((pair) => degrees.isEnd(pair)) ??
            rest[0];
        if (!next) break;
        rest = rest.filter((pair) => pair !== next);
        degrees.remove(next);
        rows.push(next);
    }
    return rows;
}

/** The pairs, those that hang together as one group. */
export function groupPairs(pairs: readonly Pair[]): Pair[][] {
    return connectedGroups(pairs).map((group) => chain(group));
}

export interface Run {
    readonly tile: number;
    /** The first of its rows, counted from 0. */
    readonly start: number;
    readonly length: number;
}

/** The tiles of one side, each with the rows that follow each other. */
export function runsOf(tiles: readonly number[]): Run[] {
    const starts = [...tiles.keys()].filter((row) => tiles[row] !== tiles[row - 1]);
    return starts.map((start, index) => ({
        tile: tiles[start] ?? 0,
        start,
        length: (starts[index + 1] ?? tiles.length) - start,
    }));
}
