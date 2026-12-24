/** The topics of the loaded questions, to switch on and off. */
import { byId, make, makeButton, onClick, setHidden } from '../../../shared/dom.ts';
import { icon } from '../../../shared/icons.ts';
import type { TopicChoice, TopicFilter } from './topic-filter.ts';

const elements = {
    section: byId('category-filter', HTMLElement),
    list: byId('category-filter-list', HTMLElement),
    summary: byId('category-filter-summary', HTMLElement),
    toggleAll: byId('category-filter-toggle-all', HTMLButtonElement),
};

export class TopicChips {
    readonly #filter: TopicFilter;
    readonly #onChange: () => void;

    constructor(filter: TopicFilter, onChange: () => void) {
        this.#filter = filter;
        this.#onChange = onChange;
        onClick(elements.toggleAll, () => {
            filter.toggleAll();
            onChange();
        });
    }

    /** @param selected - how many questions are left with this choice */
    show(selected: number): void {
        const { choices, isAllSelected } = this.#filter;
        setHidden(elements.section, choices.length < 2);
        elements.list.replaceChildren(...choices.map((choice) => this.#chip(choice)));
        elements.summary.textContent = `${selected} ${selected === 1 ? 'Frage' : 'Fragen'} ausgewählt`;
        elements.toggleAll.textContent = isAllSelected ? 'Alle abwählen' : 'Alle auswählen';
    }

    #chip({ topic, count, isSelected }: TopicChoice): HTMLButtonElement {
        const chip = makeButton(
            `category-chip${isSelected ? ' selected' : ''}`,
            [
                icon('check', 16, 3.4),
                make('span', 'category-chip-label', topic ?? 'Ohne Thema'),
                make('span', 'category-chip-count', String(count)),
            ],
            () => {
                this.#filter.toggle(topic);
                this.#onChange();
            }
        );
        chip.setAttribute('aria-pressed', String(isSelected));
        return chip;
    }
}
