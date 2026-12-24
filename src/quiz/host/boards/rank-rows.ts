import { make } from '../../../shared/dom.ts';
import { avatarFigure } from '../../pieces.ts';
import { formatPoints } from '../../wording.ts';
import type { RankedPlayer } from '../players.ts';

/** The lines of a ranking; they come in one after the other. */
export function rankRows(players: readonly RankedPlayer[]): HTMLLIElement[] {
    return players.map(({ rank, avatar, name, score }, index) => {
        const row = make(
            'li',
            'rank-row',
            make('span', 'player-rank', String(rank)),
            avatarFigure(avatar),
            make('span', 'player-name', name),
            make('span', 'player-score', formatPoints(score))
        );
        row.dataset['rank'] = String(rank);
        row.style.setProperty('--i', String(index));
        return row;
    });
}
