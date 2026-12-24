/**
 * The own results of a player, question by question.
 *
 * @pure
 */
import type { Verdict } from './verdict.ts';

export interface OwnRound {
    /** The number of the question, counted from 0. */
    readonly index: number;
    readonly topics: readonly string[];
    readonly state: 'full' | 'part' | 'open';
}

export interface OwnTopic {
    readonly name: string;
    readonly rounds: readonly OwnRound[];
}

export const ROUND_STATES: Readonly<Record<Verdict, OwnRound['state']>> = {
    correct: 'full',
    partial: 'part',
    incorrect: 'open',
    none: 'open',
};

/**
 * How many brought points. Fully and partly right count the same: a student
 * who is partly right again and again is learning well.
 */
export function countScored(rounds: readonly OwnRound[]): number {
    return rounds.filter(({ state }) => state !== 'open').length;
}

/** What went best comes first. */
export function byTopic(rounds: readonly OwnRound[]): OwnTopic[] {
    const names = new Set(rounds.flatMap(({ topics }) => topics));
    const share = (topic: OwnTopic): number => countScored(topic.rounds) / topic.rounds.length;
    return Array.from(names, (name) => ({
        name,
        rounds: rounds.filter(({ topics }) => topics.includes(name)),
    })).toSorted((a, b) => share(b) - share(a));
}
