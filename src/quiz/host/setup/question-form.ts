/** The form for a question of one's own. */
import type { ChoiceCard } from '../../../deck/card.ts';
import { byId, make, onClick } from '../../../shared/dom.ts';
import { showMessage } from '../../../shared/toast.ts';

const elements = {
    form: byId('question-form', HTMLFormElement),
    question: byId('question-text', HTMLInputElement),
    addAnswer: byId('add-option-btn', HTMLButtonElement),
    answers: byId('question-answers', HTMLElement),
};

const MIN_ANSWERS = 2;

/** One line of the form. */
interface AnswerFields {
    readonly text: HTMLInputElement;
    readonly isRight: HTMLInputElement;
}

export class QuestionForm {
    readonly #onQuestion: (card: ChoiceCard) => void;
    #answers: AnswerFields[] = [];

    constructor(onQuestion: (card: ChoiceCard) => void) {
        this.#onQuestion = onQuestion;
        onClick(elements.addAnswer, () => this.#addAnswer());
        elements.form.addEventListener('submit', (event) => {
            event.preventDefault();
            this.#submit();
        });
    }

    /** An empty form. */
    clear(): void {
        elements.question.value = '';
        elements.answers.replaceChildren();
        this.#answers = [];
        for (let count = 0; count < MIN_ANSWERS; count++) this.#addAnswer();
    }

    #addAnswer(): void {
        const name = `Antwort ${this.#answers.length + 1}`;
        const text = make('input', 'option-input');
        text.type = 'text';
        text.placeholder = name;
        text.setAttribute('aria-label', name);
        const isRight = make('input', 'correct-checkbox');
        isRight.type = 'checkbox';
        isRight.setAttribute('aria-label', `${name} ist richtig`);
        elements.answers.append(
            make('div', 'option-group', text, make('label', '', isRight, ' richtig'))
        );
        this.#answers.push({ text, isRight });
    }

    #submit(): void {
        const question = elements.question.value.trim();
        const answers = this.#answers
            .map(({ text, isRight }) => ({ text: text.value.trim(), isRight: isRight.checked }))
            .filter(({ text }) => text !== '');
        const correct = [...answers.keys()].filter((index) => answers[index]?.isRight);
        if (!question) {
            showMessage('Bitte gib eine Frage ein.', 'error');
        } else if (answers.length < MIN_ANSWERS) {
            showMessage('Bitte gib mindestens zwei Antworten ein.', 'error');
        } else if (correct.length === 0) {
            showMessage('Bitte hake mindestens eine richtige Antwort an.', 'error');
        } else {
            this.#onQuestion({ question, options: answers.map(({ text }) => text), correct });
            this.clear();
        }
    }
}
