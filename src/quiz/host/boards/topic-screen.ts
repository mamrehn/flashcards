/**
 * Covers the board before a question, while the jingle plays. It is the only
 * place that tells the topic, the number, how the question is answered and
 * whether it counts double: the question itself shows just what is needed.
 */
import { byId, make, setHidden } from '../../../shared/dom.ts';
import { typeIcon } from '../../../shared/icons.ts';
import { questionPosition } from '../../wording.ts';
import type { Game } from '../game.ts';

const elements = {
    screen: byId('phase-veil', HTMLElement),
    position: byId('veil-position', HTMLElement),
    topic: byId('veil-topic', HTMLElement),
    type: byId('veil-type', HTMLElement),
    double: byId('veil-double', HTMLElement),
    path: byId('veil-path', HTMLElement),
};

/** More steps than this need to be narrower. */
const DENSE_PATH = 24;

function lengthOf({ length }: string): 'short' | 'medium' | 'long' {
    if (length < 16) return 'short';
    return length < 40 ? 'medium' : 'long';
}

/** The way to the end, a step for each question. */
function pathSteps(game: Game): HTMLElement[] {
    return Array.from({ length: game.roundCount }, (_, index) => {
        const isDouble = game.isDouble(index);
        const step = make('i', '', isDouble ? '2×' : '');
        step.classList.toggle('double', isDouble);
        step.classList.toggle('done', index < game.index);
        step.classList.toggle('now', index === game.index);
        return step;
    });
}

export function raiseTopicScreen(game: Game): void {
    const { question, index, roundCount } = game;
    const topics = question.topics.join(', ');
    const position = questionPosition(index, roundCount);
    elements.position.textContent = topics ? position : '';
    elements.topic.textContent = topics || position;
    elements.topic.dataset['length'] = lengthOf(topics || position);
    elements.type.replaceChildren(
        typeIcon(question.matching ? 'match' : 'mc', 76),
        make('span', '', question.matching ? 'Paare zuordnen' : 'Eine oder mehrere Antworten')
    );
    setHidden(elements.double, !game.isDouble(index));
    elements.path.toggleAttribute('data-dense', roundCount > DENSE_PATH);
    elements.path.replaceChildren(...pathSteps(game));
    elements.screen.classList.add('up');
}

export function lowerTopicScreen(): void {
    elements.screen.classList.remove('up');
}
