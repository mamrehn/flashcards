/**
 * Explanations on the back of a card. They start folded: the long form is there
 * for those who want it, not in everyone's way.
 */
import { byId, isHidden, make, makeButton, onClick, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';

const elements = {
    /** Of a text or matching card. */
    single: byId('text-explanation-container', HTMLDetailsElement),
    singleText: byId('text-explanation-content', HTMLElement),
    /** Those of a choice card stand among its options. */
    options: byId('options-container-back', HTMLElement),
    toggleAll: byId('mc-explanations-toggle', HTMLButtonElement),
};
const toggleAllLabel = elements.toggleAll.querySelector('.explanation-label');
const toggleAllIcon = elements.toggleAll.querySelector('.explanations-toggle-icon');

/** What can be unfolded among the options. */
const folds = (): HTMLElement[] => [
    ...elements.options.querySelectorAll<HTMLElement>('.explained'),
];
const isOpen = (fold: HTMLElement): boolean => fold.classList.contains('open');

/**
 * The sign beside an option already says right or wrong, so a leading "Falsch:"
 * or "Richtig:" of the deck's text is left out.
 */
export function plainExplanation(text: string): string {
    const plain = text.replace(/^(?:richtig|falsch)\s*[:–-]\s*/i, '');
    // Code keeps its case: "print() zeigt …".
    return /^[_a-z]\w*[(.=[]/.test(plain) ? plain : plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** The button for all of them says what it does next. */
function labelToggleAll(): void {
    const all = folds();
    const isAllOpen = all.length > 0 && all.every((fold) => isOpen(fold));
    const what = all.length === 1 ? 'Erklärung' : 'Alle Erklärungen';
    elements.toggleAll.setAttribute('aria-expanded', String(isAllOpen));
    if (toggleAllLabel) {
        toggleAllLabel.textContent = `${what} ${isAllOpen ? 'ausblenden' : 'einblenden'}`;
    }
    toggleAllIcon?.replaceChildren(icon(isAllOpen ? 'fold' : 'unfold', 18));
}

function setOpen(fold: HTMLElement, shouldOpen: boolean): void {
    fold.classList.toggle('open', shouldOpen);
    fold.querySelector('.explain-btn')?.setAttribute('aria-expanded', String(shouldOpen));
}

/** Opens them all, or closes them once every one is open. */
function toggleAllOptions(): void {
    const all = folds();
    const shouldOpen = all.some((fold) => !isOpen(fold));
    for (const fold of all) setOpen(fold, shouldOpen);
    labelToggleAll();
}

/** The arrow at the end of an option that opens its explanation. */
function explainButton(row: HTMLElement, optionText: string): HTMLButtonElement {
    const button = makeButton('explain-btn', [icon('down', 18)], () => {
        setOpen(row, !isOpen(row));
        labelToggleAll();
    });
    button.setAttribute('aria-label', `Erklärung zu ${optionText}`);
    button.setAttribute('aria-expanded', 'false');
    return button;
}

/** Puts an explanation below an option. */
export function explainOption(row: HTMLElement, optionText: string, explanation: Node): void {
    row.classList.add('explained');
    row.append(explainButton(row, optionText), make('div', 'option-explanation', explanation));
}

/** Offers the button for all explanations, once the options are in place. */
export function offerOptionExplanations(): void {
    elements.toggleAll.hidden = folds().length === 0;
    labelToggleAll();
}

/** Offers the explanation of a text or matching card below its answer. */
export function offerExplanation(explanation = ''): void {
    elements.singleText.textContent = explanation;
    setHidden(elements.single, explanation === '');
}

/** All folded and out of the way, for the next card. */
export function resetExplanations(): void {
    elements.single.open = false;
    setHidden(elements.single, true);
    elements.toggleAll.hidden = true;
}

/** @returns false when the card explains nothing */
export function toggleExplanations(): boolean {
    if (!isHidden(elements.single)) {
        elements.single.open = !elements.single.open;
        return true;
    }
    if (elements.toggleAll.hidden) return false;
    toggleAllOptions();
    return true;
}

onClick(elements.toggleAll, toggleAllOptions);
