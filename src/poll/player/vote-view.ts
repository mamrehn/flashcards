/** The question on the phone: what can be chosen, the places, the time. */
import { Countdown } from '../../live/countdown.ts';
import { byId, make, makeButton, onClick, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { inWords } from '../wording.ts';
import type { Ballot, Choice } from './ballot.ts';

const elements = {
    timer: byId('player-timer-container', HTMLElement),
    timerBar: byId('player-timer-bar', HTMLElement),
    timerSeconds: byId('player-timer-seconds', HTMLElement),
    question: byId('player-question-text', HTMLElement),
    hint: byId('player-vote-hint', HTMLElement),
    options: byId('rank-options', HTMLElement),
    summary: byId('vote-summary', HTMLElement),
    submit: byId('submit-vote-btn', HTMLButtonElement),
};

/** From here on the list may be longer than the screen. */
const LONG_LIST = 8;
/** Up to this length two names fit side by side. */
const SHORT_NAME = 16;

/** Nobody knows yet what the button does: it says what to do first. */
function callToChoose(maxPicks: number): string {
    return maxPicks === 1
        ? 'Tippe deinen Favoriten an'
        : `Tippe bis zu ${inWords(maxPicks)} Favoriten an`;
}

/** In a long list the chosen ones may have scrolled away: they are repeated. */
function summaryOf({ chosen, maxPicks, options }: Ballot): string {
    const hasOrder = maxPicks > 1;
    if (chosen.length === 0) return hasOrder ? 'Der erste zählt am meisten.' : '';
    if (options.length <= LONG_LIST) return 'Nach dem Abgeben steht deine Wahl fest.';
    return chosen
        .map(({ label }, place) => (hasOrder ? `${place + 1}. ${label}` : label))
        .join(', ');
}

export class VoteView {
    readonly #countdown = new Countdown({
        bar: elements.timerBar,
        seconds: elements.timerSeconds,
    });
    readonly #onChange: (ballot: Ballot) => void;
    #ballot: Ballot | null = null;

    /** @param onChange - after every tap on an option */
    constructor(onSubmit: () => void, onChange: (ballot: Ballot) => void) {
        this.#onChange = onChange;
        onClick(elements.submit, onSubmit);
    }

    show(ballot: Ballot): void {
        this.#ballot = ballot;
        elements.question.textContent = ballot.question;
        elements.hint.textContent = ballot.isSecret ? 'Geheim: Niemand sieht, wie du stimmst.' : '';
        this.update();
    }

    /** After a change of the options or of the choice. */
    update(): void {
        const ballot = this.#ballot;
        if (!ballot) return;
        const { options, maxPicks, picks } = ballot;
        const longest = Math.max(...options.map(({ label }) => label.length));
        elements.options.classList.toggle(
            'in-two',
            options.length > LONG_LIST && longest <= SHORT_NAME
        );
        // The buttons are made anew: the keyboard stays on the same one.
        const focused = elements.options.querySelector<HTMLElement>(':focus')?.dataset['index'];
        elements.options.replaceChildren(
            ...options.map((option) => this.#optionButton(ballot, option))
        );
        if (focused !== undefined) {
            elements.options
                .querySelector<HTMLElement>(`[data-index="${CSS.escape(focused)}"]`)
                ?.focus();
        }
        elements.submit.disabled = picks.length === 0;
        elements.submit.textContent =
            picks.length === 0 ? callToChoose(maxPicks) : 'Stimme abgeben';
        elements.summary.textContent = summaryOf(ballot);
    }

    /** @param seconds - 0 without a time limit */
    startCountdown(seconds: number, onEnd: () => void): void {
        setHidden(elements.timer, seconds === 0);
        if (seconds > 0) this.#countdown.start(seconds, { onEnd });
        else this.#countdown.stop();
    }

    stopCountdown(): void {
        this.#countdown.stop();
        elements.timerBar.style.width = '0%';
    }

    #optionButton(ballot: Ballot, { index, label }: Choice): HTMLButtonElement {
        const { picks, maxPicks } = ballot;
        const place = picks.indexOf(index);
        const isPicked = place !== -1;
        const mark = make('span', 'choice-rank');
        if (isPicked) mark.append(maxPicks === 1 ? icon('check', 18, 3.2) : String(place + 1));
        const button = makeButton(
            `choice${isPicked ? ' picked' : ''}`,
            [mark, make('span', '', label)],
            () => {
                ballot.toggle(index);
                this.#onChange(ballot);
                this.update();
            }
        );
        button.dataset['index'] = String(index);
        button.disabled = !isPicked && maxPicks > 1 && picks.length >= maxPicks;
        button.setAttribute('aria-pressed', String(isPicked));
        return button;
    }
}
