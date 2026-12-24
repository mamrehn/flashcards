/** The controls above the decks: class chips, the folded filters, the result count. */
import { byId, make, makeButton } from '../shared/dom.ts';
import { icon } from '../shared/icons.ts';
import {
    type Facet,
    type FacetKey,
    FACETS,
    type LibraryFilter,
    sortFacetValues,
} from './filters.ts';

const GRADE: FacetKey = 'gradeLevel';

const elements = {
    gradeChips: byId('grade-chips', HTMLElement),
    panel: byId('facets-panel', HTMLElement),
    facets: byId('facets', HTMLElement),
    clear: byId('facets-clear', HTMLButtonElement),
    toggle: byId('facets-toggle', HTMLButtonElement),
    toggleLabel: byId('facets-toggle-label', HTMLElement),
    resultCount: byId('result-count', HTMLElement),
};

export class FilterPanel {
    readonly #filter: LibraryFilter;
    readonly #onChange: () => void;
    /** Groups that the user has opened or closed. */
    readonly #openedByUser = new Map<FacetKey, boolean>();

    /** @param onChange - after every change of the filter */
    constructor(filter: LibraryFilter, onChange: () => void) {
        this.#filter = filter;
        this.#onChange = onChange;
        elements.clear.addEventListener('click', () => {
            filter.clearFacets();
            onChange();
        });
        elements.toggle.addEventListener('click', () => {
            elements.panel.hidden = !elements.panel.hidden;
            elements.toggle.setAttribute('aria-expanded', String(!elements.panel.hidden));
        });
    }

    render(): void {
        this.#renderGradeChips();
        this.#renderFacets();
        this.#renderCounts();
    }

    /** One chip per class level that occurs; tapping the active one shows all again. */
    #renderGradeChips(): void {
        const grades = this.#filter.allValues(GRADE);
        const selected = this.#filter.selected(GRADE);
        elements.gradeChips.hidden = grades.length < 2;
        elements.gradeChips.replaceChildren(
            this.#gradeChip('Alle', selected.size === 0, []),
            ...grades.map((grade) => {
                const isActive = selected.has(grade);
                return this.#gradeChip(`Klasse ${grade}`, isActive, isActive ? [] : [grade]);
            })
        );
    }

    /** @param next - the levels that are chosen after a tap */
    #gradeChip(text: string, isActive: boolean, next: readonly string[]): HTMLButtonElement {
        const chip = makeButton('chip', [...(isActive ? [icon('check', 16, 3)] : []), text], () => {
            this.#filter.select(GRADE, next);
            this.#onChange();
            elements.gradeChips.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
        });
        chip.setAttribute('aria-pressed', String(isActive));
        return chip;
    }

    #renderFacets(): void {
        // Every tap draws the panel anew: the keyboard stays on the same box.
        const focused = elements.facets.querySelector<HTMLElement>(':focus')?.dataset['facet'];
        const groups = FACETS.map((facet) => this.#facetGroup(facet)).filter(
            (group) => group !== null
        );
        elements.facets.replaceChildren(
            ...(groups.length > 0 ? groups : [make('p', 'facets-empty', 'Keine Filter verfügbar.')])
        );
        if (focused === undefined) return;
        elements.facets
            .querySelector<HTMLElement>(`[data-facet="${CSS.escape(focused)}"]`)
            ?.focus();
    }

    /**
     * @returns null when the facet has nothing to offer. A single value still
     *   narrows the list when only some decks have it.
     */
    #facetGroup({ key, label, isOpenAtFirst }: Facet): HTMLDetailsElement | null {
        const counts = this.#filter.countsFor(key);
        const selected = this.#filter.selected(key);
        // What was chosen stays in the list, also when nothing is left of it:
        // otherwise nobody could take it back.
        const values = sortFacetValues(key, new Set([...counts.keys(), ...selected]));
        if (values.length === 0) return null;

        const group = make('details', 'facet-group');
        group.open = this.#openedByUser.get(key) ?? (isOpenAtFirst || selected.size > 0);
        const summary = make('summary', 'facet-summary', label);
        // The click comes before the change of state.
        summary.addEventListener('click', () => {
            this.#openedByUser.set(key, !group.open);
        });
        const options = values.map((value) =>
            this.#facetOption(key, value, counts.get(value) ?? 0)
        );
        group.append(summary, make('div', 'facet-options', ...options));
        return group;
    }

    #facetOption(key: FacetKey, value: string, count: number): HTMLLabelElement {
        const box = make('input');
        box.type = 'checkbox';
        box.checked = this.#filter.selected(key).has(value);
        box.dataset['facet'] = `${key}: ${value}`;
        box.addEventListener('change', () => {
            this.#filter.toggle(key, value, box.checked);
            this.#onChange();
        });
        return make(
            'label',
            'facet-option',
            box,
            make('span', 'facet-option-label', value),
            make('span', 'facet-option-count', String(count))
        );
    }

    #renderCounts(): void {
        const { total, visible, isActive, selectionSize } = this.#filter;
        elements.resultCount.hidden = !isActive || total === 0;
        elements.resultCount.textContent = `${visible.length} von ${total} Decks`;
        elements.clear.hidden = selectionSize === 0;
        // The class chips show their own state, so only the folded filters count.
        const folded = selectionSize - this.#filter.selected(GRADE).size;
        elements.toggleLabel.textContent = folded > 0 ? `Filter (${folded})` : 'Filter';
    }
}
