/** "Wie sicher bist du?", before the answer is shown. Answering is up to the student. */
import { byId, isHidden, setHidden } from '../../shared/dom.ts';
import type { Confidence } from '../progress/card-progress.ts';

const prompt = byId('confidence-prompt', HTMLElement);
const LEVELS: readonly Confidence[] = [1, 2, 3];
const BUTTONS = [...prompt.querySelectorAll<HTMLButtonElement>('.confidence-btn')];
/** Unsicher, Mittel, Sicher: on every type of card. */
const LETTERS: Readonly<Record<string, Confidence>> = { u: 1, m: 2, s: 3 };

export class ConfidencePrompt {
    #chosen: Confidence | null = null;

    constructor() {
        for (const [index, button] of BUTTONS.entries()) {
            button.addEventListener('click', () => {
                this.#choose(LEVELS[index] ?? null);
            });
        }
    }

    /** Null as long as nobody said how sure they are. */
    get chosen(): Confidence | null {
        return this.#chosen;
    }

    /** @param isAsked - not on every card */
    reset(isAsked: boolean): void {
        this.#choose(null);
        setHidden(prompt, !isAsked);
    }

    /**
     * @param allowsDigits - when the digits don't choose an answer
     * @returns whether the key was meant for this prompt
     */
    press(key: string, allowsDigits: boolean): boolean {
        if (isHidden(prompt)) return false;
        const byDigit = allowsDigits ? LEVELS.find((level) => String(level) === key) : undefined;
        const chosen = LETTERS[key.toLowerCase()] ?? byDigit;
        if (chosen) this.#choose(chosen);
        return chosen !== undefined;
    }

    /** Its buttons react to the space bar by themselves. */
    contains(target: EventTarget | null): boolean {
        return target instanceof Node && prompt.contains(target);
    }

    #choose(confidence: Confidence | null): void {
        this.#chosen = confidence;
        for (const [index, button] of BUTTONS.entries()) {
            const isChosen = index + 1 === confidence;
            button.classList.toggle('selected', isChosen);
            button.setAttribute('aria-pressed', String(isChosen));
        }
    }
}
