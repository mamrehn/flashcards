/** The question on the phone: only what is needed to answer it. */
import type { QuestionMessage } from '../../../server/src/protocol.ts';
import { Countdown } from '../../live/countdown.ts';
import { byId, onClick } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';

import { showCode } from '../../shared/code-view.ts';
import { questionPosition } from '../wording.ts';
import type { AnswerInput } from './answer-input.ts';
import { ChoiceInput } from './choice-input.ts';
import { MatchingInput } from './matching-input.ts';

const elements = {
    counter: byId('player-question-counter', HTMLElement),
    timer: byId('player-timer', HTMLElement),
    question: byId('player-question-text', HTMLElement),
    code: byId('player-question-code', HTMLElement),
    options: byId('options-container', HTMLElement),
    submit: byId('submit-answer-btn', HTMLButtonElement),
};

/** From this length on a question takes a smaller type size. */
const LONG_QUESTION = 110;
/** The button draws attention to itself when so little time is left. */
const LAST_MS = 3000;

function showLastSeconds(remainingMs: number): void {
    elements.submit.classList.toggle('pulse-cta', remainingMs <= LAST_MS);
}

export class QuestionView {
    readonly #countdown = new Countdown(byId('player-timer-bar', HTMLElement));
    /** When the question began, on this phone's own clock. Null once it is over. */
    #beganAt: number | null = null;
    #input: AnswerInput | null = null;

    constructor(onSubmit: () => void) {
        onClick(elements.submit, onSubmit);
    }

    /** What is chosen at the moment. */
    get answer(): readonly number[] {
        return this.#input?.answer ?? [];
    }

    show(message: QuestionMessage): void {
        const { question, code = '', codeLanguage = '', options, matching } = message;
        elements.counter.textContent = questionPosition(message.index, message.total);
        elements.question.textContent = question;
        elements.question.classList.toggle('long', question.length > LONG_QUESTION);
        showCode(elements.code, code.trimEnd(), codeLanguage);
        elements.options.classList.remove('is-locked', 'long-left', 'long-right');
        elements.timer.style.visibility = '';
        const onChange = (): void => {
            this.#showSubmit();
        };
        this.#input = matching
            ? new MatchingInput(elements.options, options, matching, onChange)
            : new ChoiceInput(elements.options, options, codeLanguage, onChange);
        this.#showSubmit();
    }

    /** How long the question has been here, as far as this phone knows. */
    get secondsGone(): number {
        return this.#beganAt === null ? 0 : (Date.now() - this.#beganAt) / 1000;
    }

    startCountdown(seconds: number, secondsGone: number, onEnd: () => void): void {
        this.#beganAt = Date.now() - secondsGone * 1000;
        this.#countdown.start(seconds, { onTick: showLastSeconds, onEnd }, secondsGone);
    }

    /** Nothing more to change: the answer is on its way, or the time is over. */
    lock(isSent: boolean): void {
        this.#countdown.stop();
        for (const button of elements.options.querySelectorAll('button')) button.disabled = true;
        elements.options.classList.add('is-locked');
        elements.timer.style.visibility = 'hidden';
        elements.submit.disabled = true;
        elements.submit.classList.remove('pulse-cta');
        // A button that merely turned grey left players unsure whether it had worked.
        if (isSent) elements.submit.replaceChildren(icon('check', 22, 3), 'Gesendet');
        else elements.submit.textContent = 'Die Zeit ist um';
    }

    /** The round is over: the time does not matter any more. */
    stop(): void {
        this.#beganAt = null;
        this.#countdown.stop();
    }

    clear(): void {
        this.stop();
        this.#input = null;
        elements.options.replaceChildren();
    }

    /**
     * The button is always there and says what to do until there is something
     * to send. If it appeared with the first choice, the finger that has just
     * tapped would send by accident.
     */
    #showSubmit(): void {
        const isEmpty = this.answer.length === 0;
        elements.submit.disabled = isEmpty;
        elements.submit.textContent = isEmpty ? (this.#input?.hint ?? '') : 'Absenden';
    }
}
