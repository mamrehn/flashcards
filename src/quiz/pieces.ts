/** Small parts that the board and the phones have in common. */
import { make } from '../shared/dom.ts';
import { codeText, highlightCode } from '../shared/code-view.ts';
import { DEFAULT_FIGURE } from './avatar.ts';
import { optionLetter } from './wording.ts';

/** Texts of this length need more than their half of the width. */
const LONG_TEXT = 24;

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

/** The code that belongs to a question, or nothing. */
export function showCode(element: HTMLElement, code: string, language: string): void {
    const highlighted = highlightCode(code, language);
    if (highlighted) {
        element.innerHTML = highlighted.html;
        element.dataset['language'] = highlighted.label;
    } else {
        element.textContent = code;
        delete element.dataset['language'];
    }
    element.classList.toggle('hidden', !code);
}

function longest(texts: readonly string[]): number {
    return Math.max(0, ...texts.map(({ length }) => length));
}

function isMuchLonger(length: number, other: number): boolean {
    return length > LONG_TEXT && length > other * 1.5;
}

/** Gives the side with the long texts of a matching question the wider column. */
export function fitColumns(
    element: HTMLElement,
    left: readonly string[],
    right: readonly string[]
): void {
    element.classList.toggle('long-left', isMuchLonger(longest(left), longest(right)));
    element.classList.toggle('long-right', isMuchLonger(longest(right), longest(left)));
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
