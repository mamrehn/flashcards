/** The card on the table: its question, what the student does with it, and the answer. */
import { byId } from '../../shared/dom.ts';
import type { DeckCard } from '../deck-card.ts';
import { surpriseNote } from '../progress/calibration.ts';
import { type GradedAnswer, PASS_SCORE } from '../progress/card-progress.ts';
import type { StudyData } from '../study-data.ts';
import { ConfidencePrompt } from './confidence-prompt.ts';
import { type Exercise } from './exercise.ts';
import { openExercise } from './exercise-for.ts';
import { toggleExplanations } from './explanations.ts';
import { FlipCard } from './flip-card.ts';
import { answerField } from './own-answer.ts';
import { RecallRating } from './recall-rating.ts';
import { clearVerdict, showVerdict, showVerdictNote } from './verdict.ts';

const elements = {
    reveal: byId('show-answer', HTMLButtonElement),
    next: byId('next-card', HTMLButtonElement),
};

/** The turn is over by then. */
const TURNED_MS = 400;

export interface TableOptions {
    readonly data: StudyData;
    /** Whether students want to be asked how sure they are. */
    readonly asksConfidence: () => boolean;
    /** @param button - the rating that was pressed; none for an answer the card graded */
    readonly onAnswer: (answer: GradedAnswer, button?: HTMLButtonElement) => void;
    readonly onNext: () => void;
}

const isGo = (key: string): boolean => key === ' ' || key === 'Enter';

export class CardTable {
    readonly flipCard = new FlipCard();
    readonly #options: TableOptions;
    readonly #confidence = new ConfidencePrompt();
    readonly #rating: RecallRating;
    #exercise: Exercise | null = null;
    #wasWrongBefore = false;

    constructor(options: TableOptions) {
        this.#options = options;
        this.#rating = new RecallRating((score, button) => {
            const { chosen: confidence } = this.#confidence;
            options.onAnswer({ score, confidence, isSelfRated: true }, button);
        });
        elements.next.addEventListener('click', options.onNext);
        this.flipCard.keepFitting();
    }

    /** @param pile - how many cards still lie below: 0, 1, or 2 for more */
    open(card: DeckCard, pile: number): void {
        const { data, asksConfidence } = this.#options;
        const lastScore = data.progress.of(card)?.history.at(-1);
        this.#wasWrongBefore = lastScore !== undefined && lastScore < PASS_SCORE;
        this.flipCard.deal(() => {
            this.#exercise = openExercise(card, data);
            clearVerdict();
            this.#rating.reset();
            elements.next.hidden = true;
            // Nobody has to think about a card that sits.
            this.#confidence.reset(asksConfidence() && !data.progress.isSitting(card));
        }, pile);
        this.flipCard.onceSettled(() => {
            // Who was quicker than the card is reading the result already.
            if (!this.flipCard.isTurned) this.#focusFront();
        });
    }

    /** Turns the card. A double tap must not count twice. */
    reveal(): void {
        if (!this.#exercise || this.flipCard.isTurned) return;
        this.flipCard.turn();
        // The next key is a rating, not one more letter; phones drop the keyboard.
        answerField.blur();
        const result = this.#exercise.reveal();
        if (result) {
            const { score } = result;
            const { chosen: confidence } = this.#confidence;
            showVerdict(result, this.#wasWrongBefore);
            showVerdictNote(confidence === null ? '' : surpriseNote({ confidence, score }));
            elements.next.hidden = false;
            elements.next.focus({ preventScroll: true });
            this.#options.onAnswer({ score, confidence, isSelfRated: false });
        } else {
            this.#rating.show();
        }
        this.flipCard.fit();
        setTimeout(() => {
            if (!elements.next.hidden) elements.next.focus({ preventScroll: true });
            else if (this.#rating.isShown) this.#rating.focus();
        }, TURNED_MS);
    }

    /** Back to the question of a card that is not rated yet. */
    turnBack(): void {
        this.flipCard.turnBack();
        if (this.#exercise?.isTyped) answerField.focus({ preventScroll: true });
    }

    /** @returns whether the key had a meaning here */
    press({ key, target }: KeyboardEvent): boolean {
        const isHandled = this.flipCard.isTurned
            ? this.#pressBack(key)
            : this.#pressFront(key, target);
        return isHandled || this.flipCard.scrollByKey(key);
    }

    #pressFront(key: string, target: EventTarget | null): boolean {
        if (this.#confidence.contains(target) && isGo(key)) return false;
        // On cards with numbered answers, the digits choose one.
        const hasNumbers = this.#exercise?.press !== undefined;
        if (this.#confidence.press(key, !hasNumbers)) return true;
        if (isGo(key)) {
            elements.reveal.click();
            return true;
        }
        return this.#exercise?.press?.(key) ?? false;
    }

    #pressBack(key: string): boolean {
        if (isGo(key) && !elements.next.hidden) {
            elements.next.click();
            return true;
        }
        return this.#rating.press(key) || (key.toLowerCase() === 'e' && toggleExplanations());
    }

    #focusFront(): void {
        const element = this.#exercise?.isTyped ? answerField : elements.reveal;
        element.focus({ preventScroll: true });
    }
}
