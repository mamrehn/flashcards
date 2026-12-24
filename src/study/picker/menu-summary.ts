/** One line above the decks: what sits, the Lernstand, the way to the details. */
import { byId, make, makeButton, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import type { StudyData } from '../study-data.ts';

const container = byId('menu-summary', HTMLElement);

function factsOf(data: StudyData): (Node | string)[] {
    const cards = data.decks.cardsOf(data.decks.names);
    const { percent, attempted, total } = data.knowledgeOf(cards);
    if (attempted === 0) return ['Noch nichts geübt'];
    const sitting = data.levelsOf(cards).levels[3];
    return [
        make('strong', '', String(sitting)),
        ` von ${total} Karten sitzen, Lernstand `,
        make('strong', '', `${percent} %`),
    ];
}

export function showMenuSummary(data: StudyData, onOpenProgress: () => void): void {
    setHidden(container, data.decks.names.length === 0);
    const button = makeButton('push-quiet', [icon('bars', 18), 'Fortschritt'], onOpenProgress);
    button.id = 'open-progress';
    container.replaceChildren(make('p', '', ...factsOf(data)), button);
}
