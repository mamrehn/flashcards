/**
 * What is worth celebrating at the end of a round: a mastered deck, a personal
 * best.
 *
 * @pure
 */
import type { Achievements } from './journal-entries.ts';

export interface DeckStanding {
    readonly name: string;
    /** The Lernstand and where it should be, in percent. */
    readonly percent: number;
    readonly goal: number;
    readonly total: number;
}

export interface Milestones {
    readonly achievements: Achievements;
    /** The names of the decks that are mastered since this round. */
    readonly mastered: readonly string[];
    readonly isBestRound: boolean;
}

export function findMilestones(
    before: Achievements,
    decks: readonly DeckStanding[],
    roundPercent: number,
    now: Date
): Milestones {
    const mastered = decks
        .filter(({ percent, goal, total }) => total > 0 && percent >= goal)
        .map(({ name }) => name)
        .filter((name) => !Object.hasOwn(before.deckMastered, name));
    const best = before.bestSessionScore;
    return {
        achievements: {
            deckMastered: {
                ...before.deckMastered,
                ...Object.fromEntries(mastered.map((name) => [name, now.toISOString()])),
            },
            bestSessionScore: Math.max(best, roundPercent),
        },
        mastered,
        // The first round ever beats nothing.
        isBestRound: best > 0 && roundPercent > best,
    };
}
