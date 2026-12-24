import { make, makeButton } from '../../../shared/dom.ts';
import { levelMark } from '../../../shared/icons.ts';
import { levelOfPercent } from '../../../shared/level.ts';
import type { DeckCard } from '../../deck-card.ts';
import { emptyNote } from './pieces.ts';
import type { WeakSpot, WeakSpots } from './weak-spots.ts';

function line({ label, percent, goal }: WeakSpot): HTMLElement {
    return make(
        'div',
        'weakspot-row',
        levelMark(levelOfPercent(percent, goal), 24),
        make('span', 'weakspot-name', label),
        make('strong', '', `${percent} %`)
    );
}

/** The weakest categories, with one tap to practise the worst of them. */
export function weakSpotList(
    { spots, worst, action }: WeakSpots,
    onPractise: (cards: readonly DeckCard[]) => void
): readonly HTMLElement[] {
    if (spots.length === 0) return [emptyNote('Noch keine geübten Karten.')];
    const list = make('div', 'weakspot-list', ...spots.map((spot) => line(spot)));
    if (worst.length === 0) return [list];
    const button = makeButton('push', [action], () => {
        onPractise(worst.flatMap(({ cards }) => cards));
    });
    button.id = 'study-weakest';
    return [list, button];
}
