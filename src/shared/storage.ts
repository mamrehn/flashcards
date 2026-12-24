/** localStorage for a browser that forbids it (it throws then) or has no room left. */

/** @returns null when there is nothing, or no storage at all */
export function readStorage(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

/** @returns whether the value is kept */
export function writeStorage(key: string, value: string): boolean {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch (error) {
        console.error(`Could not save "${key}":`, error);
        return false;
    }
}
