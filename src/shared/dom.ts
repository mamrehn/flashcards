/** Typed access to the page's own elements, and short ways to make new ones. */

/** The element with this id. The page has it: tests/unit/page-elements.test.ts checks every id. */
export function byId<T extends Element>(id: string, type: abstract new () => T): T {
    const element = document.querySelector(`#${CSS.escape(id)}`);
    if (!(element instanceof type)) throw new TypeError(`No ${type.name} with the id "${id}"`);
    return element;
}

/** A new element: make('p', 'deck-place', 'ITT, Klasse 11'). */
export function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    ...children: readonly (Node | string)[]
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.append(...children);
    return element;
}

/** Does something on every click. Nobody waits for a promise it returns. */
export function onClick(element: Element, action: () => unknown): void {
    element.addEventListener('click', () => void action());
}

/** A new <button type="button"> that does something when it is pressed. */
export function makeButton(
    className: string,
    children: readonly (Node | string)[],
    onPress: () => unknown
): HTMLButtonElement {
    const button = make('button', className, ...children);
    button.type = 'button';
    onClick(button, onPress);
    return button;
}

export function setHidden(element: Element, isHidden: boolean): void {
    element.classList.toggle('hidden', isHidden);
}

export function isHidden(element: Element): boolean {
    return element.classList.contains('hidden');
}

/** A plain tap or click. With a modifier key it opens a new tab, as everywhere. */
export function isPlainClick(event: MouseEvent): boolean {
    return !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0;
}

export function prefersReducedMotion(): boolean {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
