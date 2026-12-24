/**
 * The rules of a poll on their way to the phones.
 *
 * The relay only knows questions with options and passes nothing else on, so
 * the rules travel as the first option. The indices of a ballot refer to the
 * whole list: the first thing that can be chosen has the index 1.
 *
 * @pure
 */
import { isPlainObject, parseJson } from '../shared/json.ts';

const PREFIX = '__POLL_META__:';

export interface PollMeta {
    /** Favourites per person; with several of them their order counts. */
    readonly picksPerVoter: number;
    /** The places that the result shows. */
    readonly revealCount: number | 'all';
    /** What there is to choose: the people in the room, or typed answers. */
    readonly source: 'players' | 'fixed';
}

export function encodeMeta({ picksPerVoter, revealCount, source }: PollMeta): string {
    return PREFIX + JSON.stringify({ picksPerVoter, revealCount, source });
}

function atLeastOne(value: unknown): number | null {
    const count = Number(value);
    return Number.isFinite(count) && count >= 1 ? count : null;
}

/** @returns null when these are not the rules of a poll */
export function toPollMeta(value: unknown): PollMeta | null {
    if (!isPlainObject(value)) return null;
    const picksPerVoter = atLeastOne(value['picksPerVoter']);
    const revealCount = value['revealCount'] === 'all' ? 'all' : atLeastOne(value['revealCount']);
    if (picksPerVoter === null || revealCount === null) return null;
    const source = value['source'] === 'fixed' ? 'fixed' : 'players';
    return { picksPerVoter, revealCount, source };
}

/** @returns null for the first option of anything else, e.g. of a quiz */
export function decodeMeta(option: string | undefined): PollMeta | null {
    return option?.startsWith(PREFIX) ? toPollMeta(parseJson(option.slice(PREFIX.length))) : null;
}
