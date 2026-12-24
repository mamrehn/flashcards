import type { TextCard } from '../../../deck/card.ts';
import { byId, make, setHidden } from '../../../shared/dom.ts';
import type { Exercise, Result } from '../exercise.ts';
import { offerExplanation } from '../explanations.ts';
import { openAnswerField, showOwnAnswer, writtenAnswer } from '../own-answer.ts';
import { type AnswerPart, answersOf, isAnswer, markHits, normalizeAnswer } from './text-answer.ts';

const elements = {
    container: byId('standard-answer-container', HTMLElement),
    answer: byId('answer-text', HTMLElement),
};

/** Longer answers are set smaller. */
const LONG_ANSWER = 130;

function answerPart({ text, isHit }: AnswerPart): Node {
    if (!isHit) return document.createTextNode(text);
    const mark = make('mark', 'answer-hit', text);
    mark.title = 'Steht auch in deiner Antwort';
    return mark;
}

/** Free text: the student writes the answer, or only thinks it. */
export class TextExercise implements Exercise {
    readonly isTyped = true;
    readonly #card: TextCard;

    constructor(card: TextCard) {
        this.#card = card;
        openAnswerField();
        elements.answer.classList.toggle('answer-long', card.answer.length > LONG_ANSWER);
        setHidden(elements.container, false);
    }

    reveal(): Result | null {
        const { answer, explanation } = this.#card;
        const written = writtenAnswer();
        elements.answer.textContent = answer;
        offerExplanation(explanation);
        if (isAnswer(written, answersOf(this.#card))) {
            // Shown once when it is the answer, beside it when it is another right one.
            const isSame = normalizeAnswer(written) === normalizeAnswer(answer);
            showOwnAnswer(isSame ? '' : written);
            return { score: 1, detail: '' };
        }
        showOwnAnswer(written);
        elements.answer.replaceChildren(
            ...markHits(answer, written).map((part) => answerPart(part))
        );
        return null;
    }
}
