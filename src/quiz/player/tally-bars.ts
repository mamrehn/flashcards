import { make } from '../../shared/dom.ts';
import type { OwnRound } from './own-rounds.ts';

/** One small bar per question. Decorative: the text beside it counts. */
export function tallyBars(rounds: readonly OwnRound[]): HTMLElement {
    const bars = rounds.map(({ state }) => {
        const bar = make('i');
        bar.dataset['state'] = state;
        return bar;
    });
    const tally = make('span', 'tally', ...bars);
    tally.setAttribute('aria-hidden', 'true');
    return tally;
}
