/** How well a set of cards sits, as portions of one bar. */
import type { Level } from '../shared/level.ts';
import { make } from '../shared/dom.ts';
import type { LevelCount } from './progress/knowledge.ts';

/** The firm ones first. */
const ORDER: readonly Level[] = [3, 2, 1, 0];

export function levelPart(bar: HTMLElement, level: Level): HTMLElement {
    const parts = [...bar.querySelectorAll<HTMLElement>('[data-level]')];
    const existing = parts.find(({ dataset }) => dataset['level'] === String(level));
    if (existing) return existing;
    const part = make('i');
    part.dataset['level'] = String(level);
    bar.append(part);
    return part;
}

/** Fills the bar, or changes the portions of one that is there. */
export function drawLevelBar(
    bar: HTMLElement,
    { levels, total }: Pick<LevelCount, 'levels' | 'total'>
): void {
    for (const level of ORDER) {
        const part = levelPart(bar, level);
        part.hidden = levels[level] === 0;
        part.style.width = `${(levels[level] / Math.max(total, 1)) * 100}%`;
    }
    bar.setAttribute('role', 'img');
    bar.setAttribute(
        'aria-label',
        `Von ${total} Karten: ${levels[3]} sitzen, ${levels[2]} fast, ${levels[1]} wackeln, ${levels[0]} üben`
    );
}
