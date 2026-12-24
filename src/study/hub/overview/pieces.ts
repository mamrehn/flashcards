import { make } from '../../../shared/dom.ts';

export function section(title: string, ...content: readonly HTMLElement[]): HTMLElement {
    return make('section', 'progress-section', make('h2', '', title), ...content);
}

/** What will be here once there is something to show. */
export function emptyNote(text: string): HTMLElement {
    return make('p', 'progress-empty', text);
}
