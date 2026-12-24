import { make } from '../../../shared/dom.ts';
import { levelMark } from '../../../shared/icons.ts';
import { drawLevelBar } from '../../level-bar.ts';
import { LEVEL_WORDS, type LevelCount } from '../../progress/knowledge.ts';

/** The bar of all cards, with a line for each level: sign, word, number. */
export function levelList(count: LevelCount): readonly HTMLElement[] {
    const bar = make('div', 'level-bar');
    drawLevelBar(bar, count);
    const line = (mark: HTMLElement, word: string, number: number): HTMLElement =>
        make('li', '', mark, make('span', '', word), make('strong', '', String(number)));
    const lines = ([3, 2, 1, 0] as const).map((level) =>
        line(levelMark(level, 24), LEVEL_WORDS[level], count.levels[level])
    );
    const fresh = line(make('span', 'level-new'), 'Noch neu', count.fresh);
    return [bar, make('ul', 'level-list', ...lines, fresh)];
}
