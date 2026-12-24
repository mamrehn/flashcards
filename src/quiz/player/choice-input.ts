import { make, makeButton } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { letterBadge, optionText } from '../pieces.ts';
import type { AnswerInput } from './answer-input.ts';

/** From here on the options have to move closer together. */
const MANY_OPTIONS = 5;

/** Multiple choice. Any number of options can be right, so each has its own tick. */
export class ChoiceInput implements AnswerInput {
    readonly hint = 'Eine oder mehrere antippen';
    readonly #chosen = new Set<number>();
    readonly #onChange: () => void;

    constructor(
        container: HTMLElement,
        options: readonly string[],
        codeLanguage: string,
        onChange: () => void
    ) {
        this.#onChange = onChange;
        container.classList.toggle('options-dense', options.length > MANY_OPTIONS);
        container.replaceChildren(
            ...options.map((option, index) => this.#optionButton(option, index, codeLanguage))
        );
    }

    get answer(): readonly number[] {
        return [...this.#chosen];
    }

    #optionButton(option: string, index: number, codeLanguage: string): HTMLButtonElement {
        const letter = letterBadge(index);
        letter.setAttribute('aria-hidden', 'true');
        const tick = make('span', 'option-tick', icon('check', 20, 4));
        const button = makeButton(
            'option-btn',
            [letter, optionText(option, codeLanguage), tick],
            () => {
                if (!this.#chosen.delete(index)) this.#chosen.add(index);
                const isChosen = this.#chosen.has(index);
                button.classList.toggle('selected', isChosen);
                button.setAttribute('aria-pressed', String(isChosen));
                this.#onChange();
            }
        );
        button.setAttribute('aria-pressed', 'false');
        return button;
    }
}
