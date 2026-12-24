/**
 * Short messages at the bottom of the study app. They stack, so that several
 * in a row (an import, then a note about it) can all be read.
 */
import { make } from '../shared/dom.ts';

const MAX_SHOWN = 3;
/** So the browser sees the change and moves the message in. */
const ENTER_MS = 10;
const FADE_MS = 300;
const INFO_MS = 3200;
const ERROR_MS = 5000;

const region = make('div', 'toast-region');
region.id = 'toast-region';
document.body.append(region);

function show(message: HTMLElement, shownMs: number): void {
    region.append(message);
    // The oldest one yields.
    while (region.children.length > MAX_SHOWN) region.firstElementChild?.remove();
    setTimeout(() => {
        message.classList.add('show');
    }, ENTER_MS);
    setTimeout(() => {
        message.classList.remove('show');
        setTimeout(() => {
            message.remove();
        }, FADE_MS);
    }, shownMs);
}

export function showMessage(text: string): void {
    const message = make('div', 'message-popup', text);
    message.setAttribute('role', 'status');
    show(message, INFO_MS);
}

/** Read out at once by screen readers. */
export function showError(text: string): void {
    const message = make('div', 'message-popup message-popup--error', text);
    message.setAttribute('role', 'alert');
    show(message, ERROR_MS);
}

/** A round takes the stage: no old news over the first question. Errors stay. */
export function dismissMessages(): void {
    for (const message of region.querySelectorAll('.message-popup:not(.message-popup--error)')) {
        message.remove();
    }
}
