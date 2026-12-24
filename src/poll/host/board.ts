/** The running vote and its result on the board. */
import { Countdown } from '../../live/countdown.ts';
import { byId, make, setHidden } from '../../shared/dom.ts';
import type { RankedOption } from '../ranking.ts';
import { fillResultList } from '../result-list.ts';
import { countingRule, questionLength } from '../wording.ts';
import { layoutOptions } from './options-layout.ts';
import type { Voter } from './roster.ts';
import type { Vote } from './vote.ts';

const elements = {
    question: byId('host-question-display', HTMLElement),
    options: byId('host-live-options', HTMLElement),
    votes: byId('host-answers-count', HTMLElement),
    involved: byId('host-total-players', HTMLElement),
    timer: byId('host-timer-container', HTMLElement),
    timerBar: byId('host-timer-bar', HTMLElement),
    timerSeconds: byId('host-timer-seconds', HTMLElement),
    resultQuestion: byId('host-reveal-question', HTMLElement),
    result: byId('host-podium-list', HTMLElement),
    turnout: byId('host-reveal-turnout', HTMLElement),
    rule: byId('host-reveal-meta', HTMLElement),
};

/** So many places need room: a longer question gets a smaller type size. */
const MANY_PLACES = 5;

const countdown = new Countdown({ bar: elements.timerBar, seconds: elements.timerSeconds });

/** No counts per option: they would sway those who have not voted yet. */
export function showVote(vote: Vote, present: readonly Voter[]): void {
    const length = questionLength(vote.question);
    elements.question.textContent = vote.question;
    elements.question.dataset['length'] = length;
    const { columns, size, isScrolling } = layoutOptions(vote.options, length);
    elements.options.style.setProperty('--cols', String(columns));
    elements.options.style.setProperty('--size', String(size));
    elements.options.classList.toggle('scrolls', isScrolling);
    elements.options.replaceChildren(
        ...vote.options.map((option) => make('li', 'poll-option', option))
    );
    showTurnout(vote, present);
}

export function showTurnout(vote: Vote, present: readonly Voter[]): void {
    elements.votes.textContent = String(vote.votes);
    elements.involved.textContent = String(vote.countInvolved(present));
}

/** @param seconds - 0 without a time limit */
export function startCountdown(seconds: number, onEnd: () => void): void {
    setHidden(elements.timer, seconds === 0);
    elements.timerSeconds.textContent = '';
    if (seconds > 0) countdown.start(seconds, { onEnd });
    else countdown.stop();
}

export function stopCountdown(): void {
    countdown.stop();
}

interface Result {
    readonly podium: readonly RankedOption[];
    readonly ballots: number;
    readonly present: number;
}

export function showResult({ question, meta }: Vote, { podium, ballots, present }: Result): void {
    const length = questionLength(question);
    elements.resultQuestion.textContent = question;
    elements.resultQuestion.dataset['length'] =
        podium.length > MANY_PLACES && length === 'short' ? 'medium' : length;
    fillResultList(elements.result, podium, meta);
    // Someone may have voted and left since.
    const involved = Math.max(present, ballots);
    elements.turnout.textContent = `${ballots} von ${involved} haben abgestimmt`;
    elements.rule.textContent = countingRule(meta.picksPerVoter);
}
