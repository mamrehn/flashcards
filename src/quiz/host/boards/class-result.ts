import type { TeamResult } from '../../../../server/src/protocol.ts';
import { make } from '../../../shared/dom.ts';

/** What the class got right together, and its goal. It stands above every ranking. */
export function showClassResult(element: HTMLElement, { percent, goal }: TeamResult): void {
    const isReached = goal !== null && percent >= goal;
    const fill = make('i');
    fill.style.setProperty('--share', String(percent));
    const bar = make('div', 'class-bar', fill);
    element.classList.toggle('reached', isReached);
    element.replaceChildren(
        make('h2', '', 'Gemeinsam richtig'),
        make('strong', '', `${percent} %`),
        bar
    );
    if (goal === null) return;
    const mark = make('b');
    mark.style.setProperty('--goal', String(goal));
    bar.append(mark);
    element.append(make('p', '', isReached ? 'Klassenziel geschafft!' : `Klassenziel ${goal} %`));
}
