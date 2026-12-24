/**
 * The question on a phone and what is chosen.
 *
 * @pure
 */
import type { PollMeta } from '../poll-meta.ts';

/** The rules come before the options, see poll-meta.ts. */
const FIRST_INDEX = 1;

interface BallotContent {
    readonly question: string;
    readonly meta: PollMeta;
    /** Whether the host gets to know who voted for what. */
    readonly isSecret: boolean;
    readonly options: readonly string[];
}

/** One thing to choose, or one that was chosen. */
export interface Choice {
    /** Its number in the messages. */
    readonly index: number;
    readonly label: string;
}

export class Ballot {
    readonly question: string;
    readonly meta: PollMeta;
    readonly isSecret: boolean;
    isSent = false;
    readonly #options: string[];
    /** Indices, the favourite first. */
    #picks: number[] = [];

    constructor({ question, meta, isSecret, options }: BallotContent) {
        this.question = question;
        this.meta = meta;
        this.isSecret = isSecret;
        this.#options = [...options];
    }

    get options(): Choice[] {
        return this.#options.map((label, position) => ({ index: position + FIRST_INDEX, label }));
    }

    get picks(): readonly number[] {
        return this.#picks;
    }

    get chosen(): Choice[] {
        return this.#picks.map((index) => ({ index, label: this.labelOf(index) ?? '?' }));
    }

    /** Favourites per person, at most all of them. */
    get maxPicks(): number {
        return Math.min(this.meta.picksPerVoter, this.#options.length);
    }

    labelOf(index: number): string | undefined {
        return this.#options[index - FIRST_INDEX];
    }

    /** A latecomer who is up for election, too. */
    addOption(label: string): void {
        this.#options.push(label);
    }

    /**
     * A tap gives the next place, another one takes it back. With a single
     * favourite it simply moves the choice.
     */
    toggle(index: number): void {
        if (this.#picks.includes(index)) this.#picks = this.#picks.filter((pick) => pick !== index);
        else if (this.maxPicks === 1) this.#picks = [index];
        else this.#picks.push(index);
    }

    /**
     * Brings back an earlier choice, if all of it is still on the ballot: the
     * same question can be asked again with other people in the room.
     */
    restorePicks(chosen: readonly Choice[]): void {
        const isUnchanged = chosen.every(({ index, label }) => this.labelOf(index) === label);
        this.#picks = isUnchanged ? chosen.map(({ index }) => index) : [];
    }
}
