import { make, makeButton } from '../../../shared/dom.ts';
import type { Topic } from '../../topics.ts';
import type { Scope } from './scope.ts';

/**
 * Everything, or one deck. With a single deck there is nothing to choose.
 * @param onChoose - with the title of a topic, or null for everything
 */
export function scopeChips(
    topics: readonly Topic[],
    { topic: active }: Scope,
    onChoose: (title: string | null) => void
): HTMLElement[] {
    if (topics.length < 2) return [];
    const chip = (title: string | null): HTMLButtonElement => {
        const isActive = title === (active?.title ?? null);
        const label = make('span', 'scope-chip-label', title ?? 'Alle');
        const button = makeButton(`scope-chip${isActive ? ' active' : ''}`, [label], () => {
            if (!isActive) onChoose(title);
        });
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', String(isActive));
        return button;
    };
    const chips = make(
        'div',
        'progress-scope',
        ...[null, ...topics.map(({ title }) => title)].map((title) => chip(title))
    );
    chips.setAttribute('role', 'tablist');
    chips.setAttribute('aria-label', 'Fortschritt nach Deck');
    const caption = active?.subtitle ? [make('p', 'progress-scope-caption', active.subtitle)] : [];
    return [chips, ...caption];
}
