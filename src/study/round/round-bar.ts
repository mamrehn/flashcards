/** Above the card: which one it is, and how those of this round sit so far. */
import type { Point } from '../../shared/confetti.ts';
import { byId } from '../../shared/dom.ts';
import type { Level } from '../../shared/level.ts';
import { drawLevelBar, levelPart } from '../level-bar.ts';
import type { LevelCount } from '../progress/knowledge.ts';

const elements = {
    bar: byId('round-bar', HTMLElement),
    position: byId('cards-position', HTMLElement),
    total: byId('cards-total', HTMLElement),
};

const GREW_MS = 300;

/** The cards answered in this round, out of all its cards. */
export type RoundCount = Pick<LevelCount, 'levels' | 'total'>;

/** @param position - counted from 0 */
export function showPosition(position: number, count: RoundCount): void {
    elements.position.textContent = String(Math.min(position + 1, count.total));
    elements.total.textContent = String(count.total);
    drawLevelBar(elements.bar, count);
}

/** The portion of a level gets one card more. */
export function growPortion(level: Level, count: RoundCount): void {
    drawLevelBar(elements.bar, count);
    const part = levelPart(elements.bar, level);
    part.classList.add('grew');
    setTimeout(() => {
        part.classList.remove('grew');
    }, GREW_MS);
}

/** Where the card of a level lands: the middle of its portion. The firm ones lie on the left. */
export function landingPoint(level: Level, { levels, total }: RoundCount): Point {
    const firmer = levels.slice(level + 1).reduce((sum, count) => sum + count, 0);
    const middle = (firmer + levels[level] / 2) / total;
    const { left, top, width, height } = elements.bar.getBoundingClientRect();
    return { x: left + width * middle, y: top + height / 2 };
}
