/** What the browser keeps for us. It may forbid that, or have no room left. */
import { parseJson } from './json.ts';

class SafeStorage {
    readonly #area: () => Storage;

    /** @param area - looked up late: in private mode the access itself can throw */
    constructor(area: () => Storage) {
        this.#area = area;
    }

    /** @returns null when there is nothing, or no storage at all */
    read(key: string): string | null {
        try {
            return this.#area().getItem(key);
        } catch {
            return null;
        }
    }

    /** @returns undefined when there is nothing that can be read */
    readJson(key: string): unknown {
        return parseJson(this.read(key) ?? '');
    }

    /** @returns whether the value is kept */
    write(key: string, value: string): boolean {
        try {
            this.#area().setItem(key, value);
            return true;
        } catch (error) {
            console.error(`Could not save "${key}":`, error);
            return false;
        }
    }

    /** @returns whether the value is kept */
    writeJson(key: string, value: unknown): boolean {
        return this.write(key, JSON.stringify(value));
    }

    remove(key: string): void {
        try {
            this.#area().removeItem(key);
        } catch {
            // Without storage there is nothing to remove.
        }
    }
}

/** For all tabs and later visits. */
export const browserStorage = new SafeStorage(() => localStorage);

/** For this tab only, also after a reload. */
export const tabStorage = new SafeStorage(() => sessionStorage);
