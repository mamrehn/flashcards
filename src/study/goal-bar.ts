import { make } from '../shared/dom.ts';

export interface GoalBar {
    readonly element: HTMLElement;
    /** The part that grows with the Lernstand. */
    readonly fill: HTMLElement;
}

/** The Lernstand on its way to the goal; both in percent. */
export function goalBar(percent: number, goal: number): GoalBar {
    const fill = make('span', 'goal-fill');
    fill.style.width = `${percent}%`;
    const mark = make('span', 'goal-mark', make('span', '', `Ziel ${goal} %`));
    mark.style.left = `${goal}%`;
    const element = make('div', 'goal-bar', fill, mark);
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', `Lernstand, Ziel ${goal} Prozent`);
    return { element, fill };
}
