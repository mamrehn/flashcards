/**
 * The end of the quiz: the three in front on a podium, beside it the places
 * four and five and what the class did together. The places are revealed from
 * the third to the first, one thing at a time.
 */
import type { TeamResult } from '../../../../server/src/protocol.ts';
import { byId, make, prefersReducedMotion } from '../../../shared/dom.ts';
import { DEFAULT_FIGURE } from '../../avatar.ts';
import { celebrateWinner } from '../../celebration.ts';
import { avatarFigure } from '../../pieces.ts';
import { pointsText } from '../../wording.ts';
import type { RankedPlayer } from '../players.ts';
import { showScreen } from '../screens.ts';
import { showClassResult } from './class-result.ts';
import { rankRows } from './rank-rows.ts';

const stage = byId('leaderboard', HTMLElement);

const FIRST_STEP_MS = 250;
const STEP_MS = 700;
/** The winner has to stand before the confetti flies (quiz.css: rise). */
const WINNER_RISES_MS = 620;
/** The rest follows when the confetti has reached its peak. */
const CONFETTI_PEAK_MS = 1000;

const PENDING = 'podium-pending';
/** The second place on the left, the first in the middle, the third on the right. */
const COLUMNS = [2, 1, 3] as const;

function pedestal({ rank, avatar, name, score }: RankedPlayer, column: number): HTMLElement {
    const place = make(
        'div',
        'podium-place',
        avatarFigure(avatar, 'podium-avatar'),
        make('span', 'podium-name', name),
        make('span', 'podium-score', pointsText(score)),
        make('div', 'podium-pedestal', String(rank))
    );
    place.dataset['rank'] = String(rank);
    place.style.gridColumn = String(column);
    return place;
}

/** Those with equal points step up together. */
function revealPlaces(places: readonly HTMLElement[], onStep: () => void): number {
    const ranks = new Set(places.map(({ dataset }) => Number(dataset['rank'])));
    const steps = [...ranks].toSorted((a, b) => b - a);
    for (const [step, rank] of steps.entries()) {
        setTimeout(
            () => {
                const risen = places.filter(({ dataset }) => dataset['rank'] === String(rank));
                for (const place of risen) place.classList.remove(PENDING);
                onStep();
            },
            FIRST_STEP_MS + step * STEP_MS
        );
    }
    return FIRST_STEP_MS + (steps.length - 1) * STEP_MS;
}

/** @param onStep - for the applause; not called when nothing is revealed step by step */
export function showPodium(
    ranking: readonly RankedPlayer[],
    team: TeamResult,
    onStep: () => void
): void {
    const places = ranking
        .slice(0, COLUMNS.length)
        .map((player, index) => pedestal(player, COLUMNS[index] ?? 1));
    // In the order of the columns, for screen readers and the keyboard.
    const inOrder = places.toSorted(
        (a, b) => Number(a.style.gridColumn) - Number(b.style.gridColumn)
    );
    const classResult = make('section', 'class-result');
    showClassResult(classResult, team);
    const others = make(
        'div',
        'podium-rest',
        make('ol', 'rank-list', ...rankRows(ranking.slice(COLUMNS.length, 5))),
        classResult
    );
    stage.replaceChildren(make('div', 'podium', ...inOrder), others);
    showScreen('host-results');
    if (prefersReducedMotion()) return;

    for (const element of [...places, others]) element.classList.add(PENDING);
    const winnerAt = revealPlaces(places, onStep);
    setTimeout(() => {
        celebrateWinner(ranking[0]?.avatar || DEFAULT_FIGURE);
    }, winnerAt + WINNER_RISES_MS);
    setTimeout(
        () => {
            others.classList.remove(PENDING);
        },
        winnerAt + WINNER_RISES_MS + CONFETTI_PEAK_MS
    );
}
