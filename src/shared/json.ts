/** Data from outside (files, storage, network), before anything is known about it. */
export type JsonObject = Readonly<Record<string, unknown>>;

export function isPlainObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A text with something in it, trimmed; undefined for anything else. */
export function trimmedText(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

const POLLUTING_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * The same JSON value without the keys that reach into an object's prototype.
 * For everything that comes from a file or from storage.
 */
export function withoutPollutingKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => withoutPollutingKeys(item));
    if (!isPlainObject(value)) return value;
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => !POLLUTING_KEYS.has(key))
            .map(([key, entry]) => [key, withoutPollutingKeys(entry)])
    );
}

/** JSON.parse for text from outside; undefined when it is no JSON at all. */
export function parseJson(text: string): unknown {
    try {
        return withoutPollutingKeys(JSON.parse(text));
    } catch {
        return undefined;
    }
}
