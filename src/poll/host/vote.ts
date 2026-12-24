/**
 * One question of the host, from the start to the result.
 *
 * @pure
 */
import { encodeMeta, type PollMeta } from '../poll-meta.ts';
import type { Voter } from './roster.ts';

/** The relay takes 250 options, the rules of the poll being one of them. */
export const MAX_OPTIONS = 240;

/** What the host has set in the form. */
export interface PollDraft {
    readonly question: string;
    readonly meta: PollMeta;
    /** The typed answers; empty when the people in the room are up for election. */
    readonly answers: readonly string[];
    /** Seconds; 0 without a time limit. */
    readonly duration: number;
}

/**
 * open: the phones can vote. collecting: closed, the ballots are on their way
 * from the relay. counted: the result is out.
 */
type VotePhase = 'open' | 'collecting' | 'counted';

/** The name, with " (2)", " (3)" … when it is taken. */
function freeLabel(name: string, taken: readonly string[]): string {
    const base = name.trim() || 'Gast';
    let label = base;
    let number = 1;
    while (taken.includes(label)) {
        number++;
        label = `${base} (${number})`;
    }
    return label;
}

export class Vote {
    readonly question: string;
    readonly meta: PollMeta;
    readonly duration: number;
    phase: VotePhase = 'open';
    readonly #options: string[] = [];
    /** Whose names are up for election. */
    readonly #candidates = new Set<string>();
    /**
     * Who has voted. For what stays a secret: only the relay has the ballots,
     * and it hands them over shuffled and without names.
     */
    readonly #voted = new Set<string>();

    constructor({ question, meta, answers, duration }: PollDraft, present: readonly Voter[]) {
        this.question = question;
        this.meta = meta;
        this.duration = duration;
        this.#options.push(...answers.slice(0, MAX_OPTIONS));
        if (meta.source === 'players') for (const voter of present) this.nominate(voter);
    }

    /** What can be chosen, as it is shown. */
    get options(): readonly string[] {
        return this.#options;
    }

    /** The options as the phones get them: the rules come first. */
    get sentOptions(): string[] {
        return [encodeMeta(this.meta), ...this.#options];
    }

    get isOpen(): boolean {
        return this.phase === 'open';
    }

    get votes(): number {
        return this.#voted.size;
    }

    get isFull(): boolean {
        return this.#options.length >= MAX_OPTIONS;
    }

    /** Whether this person should still be put up for election. */
    lacks({ id }: Voter): boolean {
        return this.isOpen && this.meta.source === 'players' && !this.#candidates.has(id);
    }

    /**
     * Puts a person up for election, always at the end: the ballots refer to
     * the options by their place.
     * @returns the label, or null when there is no room for it
     */
    nominate({ id, name }: Voter): string | null {
        if (this.isFull) return null;
        const label = freeLabel(name, this.#options);
        this.#options.push(label);
        this.#candidates.add(id);
        return label;
    }

    addVoteOf(id: string): void {
        this.#voted.add(id);
    }

    /** Everybody who counts for "6 von 8": present, or gone after voting. */
    countInvolved(present: readonly Voter[]): number {
        return new Set([...this.#voted, ...present.map(({ id }) => id)]).size;
    }

    isComplete(present: readonly Voter[]): boolean {
        return present.length > 0 && present.every(({ id }) => this.#voted.has(id));
    }
}
