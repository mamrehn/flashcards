/** The result, the same on the board and on the phones. */
import { make } from '../shared/dom.ts';
import type { PollMeta } from './poll-meta.ts';
import type { RankedOption } from './ranking.ts';
import { unitOf } from './wording.ts';

/** With many places only the top ones appear one after the other. */
const MAX_TURNS = 8;
const MANY = 5;

function resultRow(
    { label, points, rank, mentions }: RankedOption,
    best: number,
    { picksPerVoter, revealCount }: Partial<PollMeta>
): HTMLLIElement {
    const bar = make('span', 'podium-bar', make('i'));
    bar.style.setProperty('--share', String((points / best) * 100));
    const words = ` ${unitOf(points, picksPerVoter)}`;
    // Next to a single winner there is room for the unit.
    const unit = revealCount === 1 ? words : make('span', 'sr-only', words);
    const score = make('span', 'podium-score', String(points), unit);
    if (mentions !== undefined) score.title = `${mentions}× gewählt`;
    return make(
        'li',
        `rank-${rank}`,
        make('span', 'podium-rank', String(rank)),
        make('span', 'podium-name', label),
        bar,
        score
    );
}

/** The places appear from the last one up, the winner after a pause of its own. */
export function fillResultList(
    list: HTMLElement,
    entries: readonly RankedOption[],
    meta: Partial<PollMeta>
): void {
    list.classList.toggle('single-result', meta.revealCount === 1);
    list.toggleAttribute('data-many', entries.length > MANY);
    if (entries.length === 0) {
        list.replaceChildren(make('li', 'no-votes', 'Es wurde nicht abgestimmt.'));
        return;
    }
    const best = Math.max(1, ...entries.map(({ points }) => points));
    const lastTurn = Math.min(entries.length, MAX_TURNS) - 1;
    const rows = entries.map((entry, index) => {
        const row = resultRow(entry, best, meta);
        const turn = index === 0 ? lastTurn + 1 : Math.max(0, lastTurn - index);
        row.style.setProperty('--turn', String(turn));
        return row;
    });
    list.replaceChildren(...rows);
}
