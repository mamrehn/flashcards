export function randomBetween(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

export function pickRandom<T>(items: readonly [T, ...T[]]): T;
export function pickRandom<T>(items: readonly T[]): T | undefined;
export function pickRandom<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(Math.random() * items.length)];
}

/** A shuffled copy (Fisher-Yates). */
export function shuffled<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let end = result.length - 1; end > 0; end--) {
        const other = Math.floor(Math.random() * (end + 1));
        const moved = result[end] as T;
        result[end] = result[other] as T;
        result[other] = moved;
    }
    return result;
}
