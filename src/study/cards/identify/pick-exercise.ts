import { canonicalLabel, type IdentifyCard } from '../../../deck/card.ts';
import { byId, make, makeButton, setHidden } from '../../../shared/dom.ts';
import { digitOf, type Exercise, type Result } from '../exercise.ts';
import { showOwnAnswer } from '../own-answer.ts';
import { choicesFor } from './identify-modes.ts';
import { photo, showPicture, showSolution } from './identify-pieces.ts';

const container = byId('identify-choices', HTMLElement);

/** Longer names stand below each other. */
const LONG_NAME = 18;

const DIRECTIONS: Readonly<Record<string, 1 | -1>> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
};

type PickMode = 'pickLabel' | 'pickMedia';

/** Which name belongs to the picture, or which picture to the name? */
export class PickExercise implements Exercise {
    readonly isTyped = false;
    readonly question: string;
    readonly #card: IdentifyCard;
    readonly #choices: readonly IdentifyCard[];
    readonly #buttons: readonly HTMLButtonElement[];
    #chosen = -1;

    constructor(card: IdentifyCard, siblings: readonly IdentifyCard[], mode: PickMode) {
        this.#card = card;
        this.#choices = choicesFor(card, siblings, mode);
        if (mode === 'pickMedia') {
            this.question = `Welches Bild zeigt ${canonicalLabel(card)}?`;
            this.#buttons = this.#choices.map(({ media }, index) =>
                this.#pictureButton(media, index)
            );
        } else {
            this.question = card.identify.prompt;
            showPicture(card);
            this.#buttons = this.#choices.map((choice, index) =>
                this.#button([canonicalLabel(choice)], index)
            );
        }
        const isLong = this.#choices.some((choice) => canonicalLabel(choice).length > LONG_NAME);
        container.classList.toggle('identify-choices-media', mode === 'pickMedia');
        container.classList.toggle('choices-long', mode === 'pickLabel' && isLong);
        container.replaceChildren(...this.#buttons);
        setHidden(container, false);
    }

    /** Number keys choose by position, arrow keys go round, as in a radio group. */
    press(key: string): boolean {
        const count = this.#choices.length;
        const digit = digitOf(key);
        if (digit >= 1 && digit <= count) {
            this.#choose(digit - 1);
            return true;
        }
        const direction = DIRECTIONS[key];
        if (!direction) return false;
        const start = this.#chosen === -1 && direction === -1 ? 0 : this.#chosen;
        this.#choose((start + direction + count) % count);
        return true;
    }

    reveal(): Result {
        for (const button of this.#buttons) button.disabled = true;
        showSolution(this.#card);
        const chosen = this.#choices[this.#chosen];
        if (chosen === this.#card) return { score: 1, detail: '' };
        if (chosen) showOwnAnswer(canonicalLabel(chosen), 'Deine Wahl');
        return { score: 0, detail: '' };
    }

    #button(content: readonly (Node | string)[], index: number): HTMLButtonElement {
        const key = make('kbd', 'key', String(index + 1));
        key.setAttribute('aria-hidden', 'true');
        const button = makeButton('identify-choice', [...content, key], () => {
            this.#choose(index);
        });
        button.setAttribute('aria-pressed', 'false');
        return button;
    }

    #pictureButton(media: string | null, index: number): HTMLButtonElement {
        const picture = photo('identify-choice-photo', media ?? '', `Auswahl ${index + 1}`);
        picture.loading = 'lazy';
        const button = this.#button([picture], index);
        button.setAttribute('aria-label', `Bild ${index + 1} auswählen`);
        return button;
    }

    #choose(index: number): void {
        this.#chosen = index;
        for (const [position, button] of this.#buttons.entries()) {
            button.classList.toggle('selected', position === index);
            button.setAttribute('aria-pressed', String(position === index));
        }
    }
}
