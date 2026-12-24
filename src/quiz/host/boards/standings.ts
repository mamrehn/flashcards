/**
 * Between two questions: the class result first, then who made the greatest
 * jump, and only the five in front. Everyone else finds their place on their
 * own phone.
 */
import { byId, make, setHidden } from '../../../shared/dom.ts';
import { avatarFigure } from '../../pieces.ts';
import { placesUpText } from '../../wording.ts';
import type { Game } from '../game.ts';
import type { Player, Players } from '../players.ts';
import { showScreen } from '../screens.ts';
import { showClassResult } from './class-result.ts';
import { rankRows } from './rank-rows.ts';

const elements = {
    questionsLeft: byId('questions-left', HTMLElement),
    classResult: byId('class-result', HTMLElement),
    jump: byId('biggest-jump', HTMLElement),
    ranking: byId('scoreboard-list', HTMLElement),
};

const SHOWN_PLACES = 5;

const placesUp = ({ place }: Player): number => place?.up ?? 0;

function showBiggestJump(players: readonly Player[]): void {
    const jumper = players.toSorted((a, b) => placesUp(b) - placesUp(a))[0];
    const hasJumped = jumper !== undefined && placesUp(jumper) > 0;
    setHidden(elements.jump, !hasJumped);
    if (!hasJumped) return;
    elements.jump.replaceChildren(
        avatarFigure(jumper.avatar),
        make(
            'div',
            '',
            make('h2', '', 'Größter Sprung'),
            make('strong', '', jumper.name),
            make('span', '', placesUpText(placesUp(jumper)))
        )
    );
}

export function showStandings({ team, roundsLeft }: Game, players: Players): void {
    showClassResult(elements.classResult, team);
    elements.questionsLeft.textContent =
        roundsLeft === 1 ? 'Noch 1 Frage' : `Noch ${roundsLeft} Fragen`;
    showBiggestJump(players.all);
    elements.ranking.replaceChildren(...rankRows(players.ranking.slice(0, SHOWN_PLACES)));
    showScreen('host-scoreboard');
}
