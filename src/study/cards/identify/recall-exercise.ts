import type { IdentifyCard } from '../../../deck/card.ts';
import type { Exercise, Result } from '../exercise.ts';
import { openAnswerField, showOwnAnswer, writtenAnswer } from '../own-answer.ts';
import { isAnswer } from '../text/text-answer.ts';
import { cueOf, namesOf } from './identify-modes.ts';
import { showPicture, showSolution } from './identify-pieces.ts';

/** Typing the name to a picture: all of it, or the part that is not given. */
export class RecallExercise implements Exercise {
    readonly isTyped = true;
    readonly question: string;
    readonly #card: IdentifyCard;
    readonly #mode: 'recall' | 'recallPart';

    constructor(card: IdentifyCard, mode: 'recall' | 'recallPart') {
        this.#card = card;
        this.#mode = mode;
        const { prompt } = card.identify;
        this.question = mode === 'recallPart' ? `${prompt} · ＿＿ ${cueOf(card)}` : prompt;
        showPicture(card);
        openAnswerField();
    }

    reveal(): Result | null {
        const written = writtenAnswer();
        showSolution(this.#card);
        showOwnAnswer(written);
        const isRight = isAnswer(written, namesOf(this.#card, this.#mode));
        return isRight ? { score: 1, detail: '' } : null;
    }
}
