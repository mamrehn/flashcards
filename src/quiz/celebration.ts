/** Confetti, and the figure of the one who is celebrated. */
import * as confetti from '../shared/confetti.ts';
import { byId } from '../shared/dom.ts';
import { pickRandom } from '../shared/random.ts';
import { avatarFigure } from './pieces.ts';

const stage = byId('confetti-container', HTMLElement);

/** See quiz.css: .confetti-avatar-… */
const ENTRANCES = [
    'pop',
    'launch',
    'wiggle',
    'bubble',
    'drop',
    'spin',
    'pulse',
    'comet',
    'multibounce',
    'orbit',
] as const;

class Celebration {
    #lastEntrance: string | undefined;

    /** Never the same entrance twice in a row. */
    popUp(avatar: string): void {
        const entrance = pickRandom(ENTRANCES.filter((name) => name !== this.#lastEntrance));
        this.#lastEntrance = entrance;
        const figure = avatarFigure(avatar, `confetti-avatar confetti-avatar-${entrance ?? 'pop'}`);
        stage.append(figure);
        figure.addEventListener('animationend', () => {
            figure.remove();
        });
    }

    clear(): void {
        stage.replaceChildren();
    }
}

const celebration = new Celebration();

/** For a right answer. */
export function celebrateAnswer(avatar: string): void {
    confetti.celebrate();
    celebration.popUp(avatar);
}

/** For the winner. */
export function celebrateWinner(avatar: string): void {
    confetti.grand();
    celebration.popUp(avatar);
}

/** At once: the next question has a time limit and can't wait for a fade. */
export function endCelebration(): void {
    void confetti.clear(1);
    celebration.clear();
}
