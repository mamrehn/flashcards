/** The form for a new question. */
import { byId, make, makeButton, onClick, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { showMessage } from '../../shared/toast.ts';
import type { PollMeta } from '../poll-meta.ts';
import { Suggestions } from './suggestions.ts';
import { MAX_OPTIONS, type PollDraft } from './vote.ts';

const elements = {
    question: byId('composer-question', HTMLTextAreaElement),
    suggestion: byId('suggestion-box', HTMLElement),
    suggestionText: byId('suggestion-text', HTMLElement),
    applySuggestion: byId('apply-suggestion-btn', HTMLButtonElement),
    nextSuggestion: byId('cycle-suggestion-btn', HTMLButtonElement),
    ownAnswers: byId('fixed-options-section', HTMLElement),
    answers: byId('composer-options', HTMLElement),
    addAnswer: byId('add-option-btn', HTMLButtonElement),
    picks: byId('composer-picks', HTMLInputElement),
    picksNote: byId('composer-picks-note', HTMLElement),
    reveal: byId('composer-reveal', HTMLInputElement),
    revealAll: byId('composer-reveal-all', HTMLInputElement),
    duration: byId('composer-duration', HTMLInputElement),
    untimed: byId('composer-untimed', HTMLInputElement),
};
const sourceChoices = document.querySelectorAll<HTMLInputElement>('input[name="poll-source"]');

const MIN_OPTIONS = 2;
const MAX_ANSWER_LENGTH = 400;
const MAX_PICKS = 20;
const DEFAULT_REVEAL = 3;
const DEFAULT_SECONDS = 45;
const MIN_SECONDS = 5;
/** Ranking a whole class takes its time. */
const MAX_SECONDS = 600;

function readNumber({ value }: HTMLInputElement, fallback: number): number {
    const number = Number.parseInt(value, 10);
    return Number.isFinite(number) ? number : fallback;
}

export class Composer {
    #suggestions = new Suggestions();
    #answers = ['', ''];

    constructor() {
        for (const choice of sourceChoices) {
            choice.addEventListener('change', () => {
                this.#showSource();
            });
        }
        elements.question.addEventListener('input', () => {
            this.#suggestions.follow(elements.question.value);
            this.#showSuggestion();
        });
        onClick(elements.applySuggestion, () => {
            this.#applySuggestion();
        });
        onClick(elements.nextSuggestion, () => {
            this.#suggestions.next(elements.question.value);
            this.#showSuggestion();
        });
        onClick(elements.addAnswer, () => {
            this.#addAnswer();
        });
        elements.picks.addEventListener('input', () => {
            this.#showPicksNote();
        });
        elements.revealAll.addEventListener('change', () => {
            elements.reveal.disabled = elements.revealAll.checked;
        });
        elements.untimed.addEventListener('change', () => {
            elements.duration.disabled = elements.untimed.checked;
        });
    }

    open(): void {
        this.#showAnswers();
        this.#showSource();
        this.#suggestions.follow(elements.question.value);
        this.#showSuggestion();
        this.#showPicksNote();
        elements.question.focus();
    }

    /** For the next question. The rules stay, so several of them go quickly. */
    clearQuestion(): void {
        elements.question.value = '';
    }

    /** For the next room. */
    reset(): void {
        this.#suggestions = new Suggestions();
    }

    /**
     * Reads the form and says what is missing.
     * @param present - how many people are in the room
     * @returns null while something is missing
     */
    readDraft(present: number): PollDraft | null {
        const question = elements.question.value.trim();
        if (!question) {
            showMessage('Schreib zuerst eine Frage.', 'error');
            elements.question.focus();
            return null;
        }
        const source = this.#source;
        const answers = source === 'fixed' ? this.#readAnswers() : [];
        if (!answers) return null;
        if (source === 'players' && present < MIN_OPTIONS) {
            showMessage('Dafür müssen mindestens zwei dabei sein.', 'error');
            return null;
        }
        const count = Math.min(source === 'fixed' ? answers.length : present, MAX_OPTIONS);
        return { question, answers, ...this.#readRules(source, count) };
    }

    #readRules(source: PollMeta['source'], options: number): Pick<PollDraft, 'meta' | 'duration'> {
        const picks = Math.max(1, readNumber(elements.picks, 1));
        const wanted = readNumber(elements.reveal, DEFAULT_REVEAL);
        const reveal = Math.min(wanted < 1 ? DEFAULT_REVEAL : wanted, options);
        const seconds = readNumber(elements.duration, DEFAULT_SECONDS);
        return {
            meta: {
                picksPerVoter: Math.min(picks, MAX_PICKS, options),
                revealCount: elements.revealAll.checked ? 'all' : reveal,
                source,
            },
            duration: elements.untimed.checked
                ? 0
                : Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, seconds)),
        };
    }

    #readAnswers(): string[] | null {
        const answers = this.#answers.map((answer) => answer.trim()).filter(Boolean);
        if (answers.length < MIN_OPTIONS) {
            showMessage('Schreib mindestens zwei Antworten.', 'error');
            return null;
        }
        const twice = answers.find((answer, index) => answers.indexOf(answer) !== index);
        if (twice === undefined) return answers;
        // The votes for it would be split between the two.
        showMessage(`Die Antwort „${twice}“ steht zweimal da.`, 'error');
        return null;
    }

    get #source(): PollMeta['source'] {
        const isFixed = [...sourceChoices].some(
            ({ checked, value }) => checked && value === 'fixed'
        );
        return isFixed ? 'fixed' : 'players';
    }

    #showSource(): void {
        setHidden(elements.ownAnswers, this.#source !== 'fixed');
    }

    #showSuggestion(): void {
        setHidden(elements.suggestion, false);
        elements.suggestionText.textContent = this.#suggestions.current;
    }

    #applySuggestion(): void {
        elements.question.value = this.#suggestions.current;
        for (const choice of sourceChoices) choice.checked = choice.value === 'players';
        this.#showSource();
        elements.question.focus();
    }

    /** With several favourites their order counts: say it where the number is set. */
    #showPicksNote(): void {
        const hasOrder = readNumber(elements.picks, 1) > 1;
        elements.picksNote.textContent = hasOrder ? 'Der erste zählt am meisten.' : '';
    }

    #addAnswer(): void {
        if (this.#answers.length >= MAX_OPTIONS) {
            showMessage(`Mehr als ${MAX_OPTIONS} Antworten gehen nicht.`, 'info');
            return;
        }
        this.#answers.push('');
        this.#showAnswers();
    }

    #removeAnswer(index: number): void {
        this.#answers.splice(index, 1);
        while (this.#answers.length < MIN_OPTIONS) this.#answers.push('');
        this.#showAnswers();
    }

    #showAnswers(): void {
        elements.answers.replaceChildren(
            ...this.#answers.map((answer, index) => this.#answerRow(answer, index))
        );
    }

    #answerRow(answer: string, index: number): HTMLElement {
        const name = `Antwort ${index + 1}`;
        const input = make('input');
        input.type = 'text';
        input.placeholder = name;
        input.setAttribute('aria-label', name);
        input.maxLength = MAX_ANSWER_LENGTH;
        input.value = answer;
        input.addEventListener('input', () => {
            this.#answers[index] = input.value;
        });
        const remove = makeButton('composer-option-remove', [icon('trash', 20)], () => {
            this.#removeAnswer(index);
        });
        remove.title = `${name} entfernen`;
        remove.setAttribute('aria-label', remove.title);
        return make('div', 'composer-option-row', input, remove);
    }
}
