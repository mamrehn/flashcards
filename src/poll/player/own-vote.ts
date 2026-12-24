import { make, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import type { Choice } from './ballot.ts';

/**
 * The own vote, folded up: it is secret, and the neighbours look on.
 * After a reload in another tab it is gone; the relay has still counted it.
 */
export function showOwnVote(target: HTMLDetailsElement, chosen: readonly Choice[]): void {
    setHidden(target, chosen.length === 0);
    target.open = false;
    target.replaceChildren(
        make('summary', '', 'Deine Wahl ansehen', icon('down', 18)),
        make('ol', '', ...chosen.map(({ label }) => make('li', '', label)))
    );
}
