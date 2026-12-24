/**
 * Who is in the room. People who dropped out keep their seat.
 *
 * @pure
 */

export interface Voter {
    readonly id: string;
    readonly name: string;
    readonly isConnected: boolean;
}

const NAMELESS = 'Gast';

/** Finds the same name also in another spelling: "anna  b" is "Anna B". */
export function nameKey(name: string): string {
    return name.toLocaleLowerCase('de').replaceAll(/\s+/g, ' ').trim();
}

export class Roster {
    readonly #voters = new Map<string, Voter>();

    get all(): Voter[] {
        return [...this.#voters.values()];
    }

    get connected(): Voter[] {
        return this.all.filter(({ isConnected }) => isConnected);
    }

    get disconnected(): Voter[] {
        return this.all.filter(({ isConnected }) => !isConnected);
    }

    find(id: string): Voter | undefined {
        return this.#voters.get(id);
    }

    enter(id: string, name: string): Voter {
        const voter = { id, name: name || this.find(id)?.name || NAMELESS, isConnected: true };
        this.#voters.set(id, voter);
        return voter;
    }

    leave(id: string): void {
        const voter = this.find(id);
        if (voter) this.#voters.set(id, { ...voter, isConnected: false });
    }

    rename(id: string, name: string): void {
        const voter = this.find(id);
        if (voter) this.#voters.set(id, { ...voter, name });
    }

    /** Takes over what the relay knows: the host has missed what happened meanwhile. */
    replaceBy(voters: readonly Voter[]): void {
        const known = new Map(this.#voters);
        // Those who are still there keep their place in the order.
        const ids = new Set(voters.map(({ id }) => id));
        for (const id of known.keys()) if (!ids.has(id)) this.#voters.delete(id);
        for (const { id, name, isConnected } of voters) {
            this.enter(id, name);
            if (!isConnected) this.leave(id);
        }
    }

    clear(): void {
        this.#voters.clear();
    }

    /** Names that occur more than once, as keys: often one person with two devices. */
    duplicateNames(): Set<string> {
        const keys = this.all.map(({ name }) => nameKey(name));
        return new Set(keys.filter((key, index) => keys.indexOf(key) !== index));
    }
}
