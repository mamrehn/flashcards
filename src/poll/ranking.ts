/**
 * Counts the ballots of a poll (Borda count) and gives out the places.
 *
 * @pure
 */
import type { PollMeta } from './poll-meta.ts';

export interface RankedOption {
    readonly label: string;
    readonly points: number;
    /** Equal points share a place, and the next one is left out: 1, 1, 3. */
    readonly rank: number;
    /** How often it was chosen; the phones do not get to know it. */
    readonly mentions?: number;
}

type Scored = Omit<RankedOption, 'rank'>;

/** @param entries - the most points first */
export function withRanks<T extends { readonly points: number }>(
    entries: readonly T[]
): (T & { readonly rank: number })[] {
    return entries.map((entry) => ({
        ...entry,
        rank: entries.findIndex(({ points }) => points === entry.points) + 1,
    }));
}

/** With three favourites the first one gets three points, the third one a single one. */
function countPoints(
    options: readonly string[],
    ballots: readonly (readonly number[])[],
    picksPerVoter: number
): Scored[] {
    const scores = options.map((label) => ({ label, points: 0, mentions: 0 }));
    for (const ballot of ballots) {
        const counted = new Set<number>();
        for (const [place, index] of ballot.slice(0, picksPerVoter).entries()) {
            // The first option of a question carries the rules.
            const score = scores[index - 1];
            if (!score || counted.has(index)) continue;
            counted.add(index);
            score.points += picksPerVoter - place;
            score.mentions++;
        }
    }
    return scores;
}

/** The places that are shown: with ties on the last place they can be more. */
export function countBallots(
    options: readonly string[],
    ballots: readonly (readonly number[])[],
    { picksPerVoter, revealCount, source }: PollMeta
): RankedOption[] {
    const ranked = withRanks(
        countPoints(options, ballots, picksPerVoter).toSorted(
            (a, b) => b.points - a.points || a.label.localeCompare(b.label, 'de')
        )
    );
    if (revealCount === 'all') return ranked;
    // Nobody is shown with 0 votes: after a clear winner the whole rest of the
    // class would share "place 2". For typed answers a 0 says something, as
    // long as anyone voted at all.
    const showsZero = source === 'fixed' && ballots.length > 0;
    return ranked.filter(({ rank, points }) => rank <= revealCount && (points > 0 || showsZero));
}
