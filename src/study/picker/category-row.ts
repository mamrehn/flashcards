/** A category of a topic: chosen as a whole, or only some types of its cards. */
import { cardType } from '../../deck/card.ts';
import { make, makeButton } from '../../shared/dom.ts';
import { typeIcon } from '../../shared/icons.ts';
import { CARD_TYPES, type TypeInfo } from '../card-types.ts';
import { type Category, UNCATEGORIZED } from '../topics.ts';

const ICON_PX = 17;

export interface CategoryRowOptions {
    /** Whether the types can be chosen: only where there are several. */
    readonly hasTypes: boolean;
    readonly isSelected: () => boolean;
    readonly isTypeOn: (type: TypeInfo['type']) => boolean;
    readonly onSelect: (isSelected: boolean) => void;
    readonly onToggleType: (type: TypeInfo['type']) => void;
}

/** For example 7 free text cards: on, or left out. */
function typeChip(
    { type, name, icon }: TypeInfo,
    count: number,
    { isTypeOn, onToggleType }: CategoryRowOptions
): HTMLButtonElement {
    const show = (): void => {
        chip.classList.toggle('selected', isTypeOn(type));
        chip.setAttribute('aria-pressed', String(isTypeOn(type)));
    };
    const chip = makeButton('type-chip', [typeIcon(icon, ICON_PX), String(count)], () => {
        onToggleType(type);
        show();
    });
    chip.dataset['type'] = type;
    chip.title = `${name}: an- oder abwählen`;
    chip.setAttribute('aria-label', `${count} ${name}`);
    show();
    return chip;
}

export class CategoryRow {
    readonly element: HTMLElement;
    readonly #options: CategoryRowOptions;
    readonly #checkbox = make('input', 'category-checkbox');

    constructor({ name, cards }: Category, options: CategoryRowOptions) {
        this.#options = options;
        this.#checkbox.type = 'checkbox';
        this.#checkbox.addEventListener('change', () => {
            options.onSelect(this.#checkbox.checked);
        });
        const chips = CARD_TYPES.map((info) => ({
            info,
            count: cards.filter(({ card }) => cardType(card) === info.type).length,
        }))
            .filter(({ count }) => count > 0)
            .map(({ info, count }) => typeChip(info, count, options));
        const label = name === UNCATEGORIZED ? 'Allgemein' : name;
        this.element = make(
            'div',
            'category-row',
            make('label', 'category-label', this.#checkbox, make('span', 'category-name', label)),
            make('span', 'category-count', String(cards.length)),
            ...(options.hasTypes ? [make('span', 'type-chips', ...chips)] : [])
        );
        this.refresh();
    }

    refresh(): void {
        this.#checkbox.checked = this.#options.isSelected();
    }
}
