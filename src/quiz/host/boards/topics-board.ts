/** After the podium: which topics sit, and which need another look. */
import { byId, make } from '../../../shared/dom.ts';
import { levelMark } from '../../../shared/icons.ts';
import { levelOfPercent } from '../../../shared/level.ts';
import type { Game, TopicResult } from '../game.ts';
import { showScreen } from '../screens.ts';

const elements = {
    total: byId('topics-total', HTMLElement),
    list: byId('topics-list', HTMLElement),
};

/** More than eight are not legible from the last row: the four best and the four weakest. */
const HALF = 4;
const MANY = 5;

function topicRow({ name, percent }: TopicResult): HTMLLIElement {
    const level = levelOfPercent(percent);
    const fill = make('i');
    fill.style.setProperty('--share', String(percent));
    fill.style.background = `var(--level-${level})`;
    return make(
        'li',
        '',
        levelMark(level, 76),
        make('span', '', name),
        make('span', 'topic-bar', fill),
        make('strong', '', `${percent} %`)
    );
}

export function showTopics({ team, topics }: Game): void {
    const shown =
        topics.length > HALF * 2 ? [...topics.slice(0, HALF), ...topics.slice(-HALF)] : topics;
    elements.total.textContent = `Gemeinsam ${team.percent} % richtig`;
    elements.list.toggleAttribute('data-many', shown.length > MANY);
    elements.list.replaceChildren(...shown.map((topic) => topicRow(topic)));
    showScreen('host-topics');
}
