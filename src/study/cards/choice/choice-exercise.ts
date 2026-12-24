import type { ChoiceCard } from '../../../deck/card.ts';
import { compareChoice, shareOf } from '../../../deck/grading.ts';
import { longestLine } from '../../../shared/code-text.ts';
import { codeText } from '../../../shared/code-view.ts';
import { byId, make, setHidden } from '../../../shared/dom.ts';
import { icon } from '../../../shared/icons.ts';
import { shuffled } from '../../../shared/random.ts';
import { digitOf, type Exercise, type Result } from '../exercise.ts';
import { showChoiceResult } from './choice-result.ts';

const container = byId('options-container', HTMLElement);

/** Up to these lengths, options stand side by side. */
const SHORT_OPTION = 10;
const MEDIUM_OPTION = 32;
/** With fewer there is room enough below each other. */
const MIN_FOR_PAIRS = 4;

/** An option with its tick box. The whole row can be tapped. */
class OptionRow {
    readonly index: number;
    readonly element: HTMLDivElement;
    readonly #checkbox = make('input', 'option-checkbox');

    /**
     * @param index - of the option on the card
     * @param position - on the screen: the key that toggles it
     */
    constructor(index: number, position: number, text: DocumentFragment) {
        this.index = index;
        const id = `option-${position}`;
        this.#checkbox.type = 'checkbox';
        this.#checkbox.id = id;
        this.#checkbox.tabIndex = -1;

        // The number is only for the keyboard: as a badge of its own nobody
        // takes it for a part of the answer ("1. 2").
        const key = make('kbd', 'key', String(position + 1));
        key.setAttribute('aria-hidden', 'true');
        const label = make(
            'label',
            '',
            make('span', 'option-tick', icon('check', 14, 4)),
            make('span', 'option-text', text),
            key
        );
        label.htmlFor = id;

        this.element = make('div', 'option-item', this.#checkbox, label);
        this.element.tabIndex = 0;
        this.element.setAttribute('role', 'checkbox');
        this.element.dataset['index'] = String(index);
        this.#show();
        this.element.addEventListener('click', ({ target }) => {
            // The box and its label toggle by themselves.
            const isNative =
                target instanceof Node && (target === this.#checkbox || label.contains(target));
            if (isNative) this.#show();
            else this.toggle();
        });
        this.element.addEventListener('keydown', (event) => {
            if (!this.#press(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
        });
    }

    get isChosen(): boolean {
        return this.#checkbox.checked;
    }

    toggle(): void {
        this.#checkbox.checked = !this.#checkbox.checked;
        this.#show();
    }

    #press(key: string): boolean {
        const neighbours: Readonly<Record<string, Element | null>> = {
            ArrowDown: this.element.nextElementSibling,
            ArrowRight: this.element.nextElementSibling,
            ArrowUp: this.element.previousElementSibling,
            ArrowLeft: this.element.previousElementSibling,
        };
        if (key === ' ' || key === 'Enter') {
            this.toggle();
            return true;
        }
        const neighbour = neighbours[key];
        if (neighbour instanceof HTMLElement) neighbour.focus();
        return neighbour !== undefined;
    }

    #show(): void {
        this.element.classList.toggle('selected', this.isChosen);
        this.element.setAttribute('aria-checked', String(this.isChosen));
    }
}

/** Multiple choice. Several options can be right, and nothing says how many. */
export class ChoiceExercise implements Exercise {
    readonly isTyped = false;
    readonly #card: ChoiceCard;
    readonly #rows: readonly OptionRow[];

    constructor(card: ChoiceCard) {
        this.#card = card;
        this.#rows = shuffled([...card.options.keys()]).map(
            (index, position) =>
                new OptionRow(
                    index,
                    position,
                    codeText(card.options[index] ?? '', card.codeLanguage)
                )
        );
        const longest = longestLine(card.options);
        const isInPairs = card.options.length >= MIN_FOR_PAIRS;
        container.classList.toggle('options-short', isInPairs && longest <= SHORT_OPTION);
        container.classList.toggle('options-medium', isInPairs && longest <= MEDIUM_OPTION);
        container.replaceChildren(...this.#rows.map(({ element }) => element));
        setHidden(container, false);
    }

    press(key: string): boolean {
        const row = this.#rows[digitOf(key) - 1];
        row?.toggle();
        return row !== undefined;
    }

    reveal(): Result {
        const chosen = this.#rows.filter(({ isChosen }) => isChosen).map(({ index }) => index);
        const comparison = compareChoice(this.#card.correct, chosen);
        showChoiceResult(
            this.#card,
            this.#rows.map(({ index }) => index),
            comparison
        );
        const { found, outOf } = comparison;
        return {
            score: shareOf(comparison),
            detail: `${found} von ${outOf} richtig ausgewählt`,
        };
    }
}
