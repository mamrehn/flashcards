/** Reading values of messages nobody has checked yet. */

export type JsonObject = Readonly<Record<string, unknown>>;

/**
 * The fields that a value should have, none of them checked: reading one that
 * the type does not know is an error.
 */
export type Unchecked<T> = { readonly [Field in keyof T]?: unknown };

export function isPlainObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function asString(value: unknown, maxLength = 200): string {
    return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

export function isIntegerBetween(value: unknown, min: number, max: number): value is number {
    return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

export function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

export function asRoomCode(value: unknown): string {
    return asString(value, 20).replaceAll(/\s/g, '').toUpperCase();
}

export function asSessionId(value: unknown): string | null {
    return typeof value === 'string' && value.startsWith('sess-') && value.length <= 64
        ? value
        : null;
}

export function asScore(value: unknown): number {
    return isFiniteNumber(value) && value >= 0 ? value : 0;
}
