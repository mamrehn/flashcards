/** The cards of one level: to practise, to read, and to file by hand. */
import { make, makeButton } from '../../../shared/dom.ts';
import { icon, levelMark } from '../../../shared/icons.ts';
import { LEVEL_WORDS } from '../../progress/knowledge.ts';
import { cardCount } from '../../wording.ts';
import { type LevelGroup, type ManagedCard, playableCards } from './managed-cards.ts';

export interface LevelGroupOptions {
    readonly group: LevelGroup;
    readonly isOpen: boolean;
    readonly isSelected: boolean;
    readonly onToggle: (isOpen: boolean) => void;
    readonly onSelect: (isSelected: boolean) => void;
    readonly onRead: () => void;
    readonly onMove: (card: ManagedCard) => unknown;
    readonly onDelete: (card: ManagedCard) => unknown;
}

function countText({ cards }: LevelGroup): string {
    const playable = playableCards(cards).length;
    const gone = cards.length - playable;
    return cardCount(playable) + (gone > 0 ? `, ${gone} nicht mehr im Deck` : '');
}

function cardLine(card: ManagedCard, { onMove, onDelete }: LevelGroupOptions): HTMLElement {
    const move = makeButton('link-btn', ['Verschieben'], () => onMove(card));
    move.title = 'Anders einordnen';
    const remove = makeButton('link-btn', ['Löschen'], () => onDelete(card));
    remove.title =
        'Aus der Wiederholung entfernen (der Lernfortschritt dieser Karte wird gelöscht)';
    const gone = 'Nicht mehr im Deck – „Aufräumen“ entfernt den Eintrag.';
    return make(
        'div',
        'sr-card-item',
        make('div', 'sr-card-question', card.question || 'Unbekannte Frage'),
        ...(card.deckCard ? [] : [make('div', 'sr-card-orphan', gone)]),
        make('div', 'sr-card-meta', make('div', 'sr-card-actions', move, remove))
    );
}

export class LevelGroupView {
    readonly element: HTMLElement;
    readonly #options: LevelGroupOptions;
    readonly #checkbox = make('input', 'sr-bucket-checkbox');
    readonly #toggle: HTMLButtonElement;
    readonly #cards: HTMLElement;

    constructor(options: LevelGroupOptions) {
        this.#options = options;
        const { group, isOpen, isSelected, onSelect, onRead } = options;
        const word = LEVEL_WORDS[group.level];

        this.#checkbox.type = 'checkbox';
        this.#checkbox.setAttribute('aria-label', `${word} zum Üben auswählen`);
        this.#checkbox.addEventListener('change', () => {
            this.select(this.#checkbox.checked);
            onSelect(this.#checkbox.checked);
        });
        const count = make('span', 'sr-bucket-count', countText(group));
        this.#toggle = makeButton(
            'sr-bucket-toggle',
            [make('span', 'sr-bucket-title', word), make('span', 'sr-bucket-sub', count)],
            () => {
                // The click reaches the header, which can be tapped as a whole.
            }
        );
        const read = makeButton('sr-bucket-book-btn', [icon('book')], onRead);
        read.title = 'Im Lesemodus ansehen';
        read.setAttribute('aria-label', `${word} im Lesemodus ansehen`);

        const header = make(
            'div',
            'sr-bucket-header',
            this.#checkbox,
            levelMark(group.level, 24),
            this.#toggle,
            read
        );
        header.addEventListener('click', ({ target }) => {
            if (target === this.#checkbox) return;
            if (target instanceof Node && read.contains(target)) return;
            const shouldOpen = !this.#cards.classList.contains('expanded');
            this.#setOpen(shouldOpen);
            options.onToggle(shouldOpen);
        });

        this.#cards = make(
            'div',
            'sr-bucket-cards',
            ...group.cards.map((card) => cardLine(card, options))
        );
        this.#cards.id = `bucket-cards-${group.level}`;
        this.#toggle.setAttribute('aria-controls', this.#cards.id);
        this.element = make('div', 'sr-bucket', header, this.#cards);
        this.element.dataset['level'] = String(group.level);
        this.#setOpen(isOpen);
        this.select(isSelected);
    }

    get group(): LevelGroup {
        return this.#options.group;
    }

    select(isSelected: boolean): void {
        this.#checkbox.checked = isSelected;
        this.element.classList.toggle('selected', isSelected);
    }

    #setOpen(isOpen: boolean): void {
        this.#cards.classList.toggle('expanded', isOpen);
        this.#toggle.setAttribute('aria-expanded', String(isOpen));
    }
}
