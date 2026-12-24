/** The question on the board, and then its solution in the same place. */
import { Countdown } from '../../../live/countdown.ts';
import { byId, make } from '../../../shared/dom.ts';
import { levelMark } from '../../../shared/icons.ts';
import { fitColumns, flyIn, letterBadge, optionText } from '../../pieces.ts';
import { showCode } from '../../../shared/code-view.ts';
import { pairKeys } from '../../scoring.ts';
import { questionPosition } from '../../wording.ts';
import type { Game } from '../game.ts';
import type { LiveQuestion } from '../live-question.ts';
import type { Players } from '../players.ts';
import { isScreenShown, showScreen } from '../screens.ts';
import { fitStage } from './fit-stage.ts';

const elements = {
    board: byId('host-question-display', HTMLElement),
    counter: byId('question-counter', HTMLElement),
    summary: byId('solution-summary', HTMLElement),
    question: byId('current-question-text', HTMLElement),
    code: byId('current-question-code', HTMLElement),
    options: byId('host-current-options', HTMLElement),
    answers: byId('answers-count', HTMLElement),
    players: byId('total-players', HTMLElement),
};

type Answers = readonly (readonly number[])[];

export const boardCountdown = new Countdown({
    bar: byId('timer-bar', HTMLElement),
    seconds: byId('timer-seconds', HTMLElement),
});

addEventListener('resize', () => {
    if (isScreenShown('host-question-display')) fitStage(elements.board);
});

function optionItems({ options, codeLanguage }: LiveQuestion): HTMLLIElement[] {
    return options.map((option, index) =>
        make('li', '', letterBadge(index), optionText(option, codeLanguage))
    );
}

/**
 * Terms and assignments in two stacks far apart: right beside each other, two
 * of them would look like a pair, and sometimes be one.
 */
function matchingColumns(options: readonly string[], terms: number): HTMLLIElement[] {
    return [options.slice(0, terms), options.slice(terms)].map((texts) =>
        make('li', 'host-match-col', ...texts.map((text) => make('span', 'host-match-item', text)))
    );
}

/** Small, for the teacher: it tells how much there is to talk about. */
function voteCount(count: number): HTMLElement {
    const shown = make('span', '', `${count}×`);
    shown.setAttribute('aria-hidden', 'true');
    return make('span', 'solution-votes', shown, make('span', 'sr-only', `${count}-mal gewählt`));
}

/** Everyone may choose several options, so the counts don't add up to the class. */
function solutionItems(
    { options, correct, codeLanguage }: LiveQuestion,
    answers: Answers
): HTMLLIElement[] {
    return options.map((option, index) => {
        const isRight = correct.includes(index);
        const text = make('span', 'solution-text', optionText(option, codeLanguage));
        if (isRight) text.append(levelMark(3, 64, 'check'), make('span', 'sr-only', 'richtig'));
        const votes = answers.filter((answer) => answer.includes(index)).length;
        return make('li', isRight ? 'right' : '', letterBadge(index), text, voteCount(votes));
    });
}

/** The right pairs, then the assignments that belong to nothing. */
function pairItems(
    { options, correct }: LiveQuestion,
    terms: number,
    answers: Answers
): HTMLLIElement[] {
    const textAt = (index: number): HTMLElement =>
        make('span', 'option-text', options[index] ?? '');
    const made = answers.map((answer) => pairKeys(answer));
    const pairs = Array.from(pairKeys(correct), (key) => {
        const [term = 0, assignment = 0] = key.split(':').map(Number);
        const votes = made.filter((keys) => keys.has(key)).length;
        return make(
            'li',
            'right',
            textAt(term),
            make('i', 'solution-joint'),
            textAt(assignment),
            voteCount(votes)
        );
    });
    const leftOver = options.filter((_, index) => index >= terms && !correct.includes(index));
    const notes = leftOver.map((text) =>
        make('li', '', make('span', 'option-text', `„${text}“ passt zu keinem Begriff.`))
    );
    return [...pairs, ...notes];
}

export function showAnswerCount(players: Players): void {
    elements.answers.textContent = String(players.answerCount);
    elements.players.textContent = String(players.connected.length);
}

/** Nothing on it but the question, the answers, the time, and how many have answered. */
export function showQuestion({ question, index, roundCount }: Game, players: Players): void {
    const { options, matching } = question;
    const terms = matching?.left ?? 0;
    elements.board.dataset['phase'] = 'question';
    elements.counter.textContent = questionPosition(index, roundCount);
    elements.question.textContent = question.question;
    showCode(elements.code, question.code, question.codeLanguage);
    elements.options.classList.toggle('host-matching', matching !== null);
    fitColumns(elements.options, options.slice(0, terms), matching ? options.slice(terms) : []);
    elements.options.replaceChildren(
        ...(matching ? matchingColumns(options, terms) : optionItems(question))
    );
    showAnswerCount(players);
    showScreen('host-question-display');
    fitStage(elements.board);
    flyIn(elements.board);
}

/** Stays until the teacher goes on: this is the moment to explain. */
export function showSolution({ question, lastPercent }: Game, players: Players): void {
    const answers = players.all.map(({ answer }) => answer ?? []);
    elements.board.dataset['phase'] = 'solution';
    elements.summary.textContent = `Gemeinsam ${lastPercent} % richtig`;
    elements.options.replaceChildren(
        ...(question.matching
            ? pairItems(question, question.matching.left, answers)
            : solutionItems(question, answers))
    );
    fitStage(elements.board);
}
