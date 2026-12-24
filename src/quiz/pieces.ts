/** Small parts that the board and the phones have in common. */
import { codeText } from '../shared/code-view.ts';
import { widenColumn } from '../shared/columns.ts';
import { make } from '../shared/dom.ts';
import { DEFAULT_FIGURE } from './avatar.ts';
import { optionLetter } from '../shared/code-text.ts';

/** The figure of a player. Decorative: the name beside it says who it is. */
export function avatarFigure(avatar: string, className = 'player-avatar'): HTMLSpanElement {
    const figure = make('span', className, avatar || DEFAULT_FIGURE);
    figure.setAttribute('aria-hidden', 'true');
    return figure;
}

/** The coloured letter of an option. */
export function letterBadge(index: number): HTMLSpanElement {
    const letter = optionLetter(index);
    const badge = make('span', 'option-letter', letter);
    badge.dataset['letter'] = letter;
    return badge;
}

/** An answer, its code highlighted. */
export function optionText(text: string, codeLanguage: string): HTMLSpanElement {
    return make('span', 'option-text', codeText(text, codeLanguage));
}

function longest(texts: readonly string[]): number {
    return Math.max(0, ...texts.map(({ length }) => length));
}

/** Gives the side with the long texts of a matching question the wider column. */
export function fitColumns(
    element: HTMLElement,
    left: readonly string[],
    right: readonly string[]
): void {
    widenColumn(element, longest(left), longest(right));
}

/** Plays an entrance again: the class has to be gone for a frame. */
export function replayAnimation(element: HTMLElement, className: string): void {
    element.classList.remove(className);
    requestAnimationFrame(() => {
        element.classList.add(className);
    });
}

export function flyIn(element: HTMLElement): void {
    replayAnimation(element, 'phase-fly-up');
}
