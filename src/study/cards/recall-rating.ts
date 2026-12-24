/** "Wie gut wusstest du es?", when only the student can tell. */
import { byId, isHidden, setHidden } from '../../shared/dom.ts';
import { digitOf } from './exercise.ts';

const group = byId('recall-rating', HTMLElement);
const BUTTONS = [...group.querySelectorAll<HTMLButtonElement>('.recall-rating-btn')];

export class RecallRating {
    #isDecided = false;

    /** @param onRate - with the score and the button that was pressed */
    constructor(onRate: (score: number, button: HTMLButtonElement) => void) {
        for (const button of BUTTONS) {
            button.addEventListener('click', () => {
                if (this.#isDecided) return;
                this.#isDecided = true;
                group.classList.add('decided');
                button.classList.add('chosen');
                onRate(Number(button.dataset['score']), button);
            });
        }
    }

    get isShown(): boolean {
        return !isHidden(group);
    }

    reset(): void {
        this.#isDecided = false;
        group.classList.remove('decided');
        for (const button of BUTTONS) button.classList.remove('chosen');
        setHidden(group, true);
    }

    show(): void {
        setHidden(group, false);
    }

    focus(): void {
        BUTTONS[0]?.focus({ preventScroll: true });
    }

    /**
     * The keys 1 to 4 rate, the arrows go from button to button.
     * @returns whether the key was meant for this group
     */
    press(key: string): boolean {
        if (!this.isShown) return false;
        const chosen = BUTTONS[digitOf(key) - 1];
        if (chosen) {
            chosen.click();
            return true;
        }
        const isForward = key === 'ArrowRight';
        if (!isForward && key !== 'ArrowLeft') return false;
        const focused = BUTTONS.findIndex((button) => button === document.activeElement);
        const next = focused === -1 || isForward ? focused + 1 : focused - 1;
        BUTTONS[Math.min(Math.max(next, 0), BUTTONS.length - 1)]?.focus();
        return true;
    }
}
