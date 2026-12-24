/** The card itself: it is turned, fits the window, and makes room for the next one. */
import { byId, isHidden, prefersReducedMotion, setHidden } from '../../shared/dom.ts';
import type { Point } from '../../shared/confetti.ts';

const container = byId('card-container', HTMLElement);
const card = byId('flip-card', HTMLElement);
const front = contentOf('.card-front');
const back = contentOf('.card-back');

/** Matches cards.css: the next card moves up. */
const NEXT_UP_MS = 260;
/** In case the end of that animation is never reported. */
const SETTLED_AFTER_MS = 700;
/** From this width on, code can stand beside the options. */
const MIN_WIDTH_BESIDE = 700;
/** How much of the visible part one arrow key scrolls. */
const SCROLL_SHARE = 0.6;

/** The part of a side that scrolls. */
function contentOf(side: string): HTMLElement {
    const content = card.querySelector<HTMLElement>(`${side} .card-content`);
    if (!content) throw new Error(`The card has no ${side}`);
    return content;
}

const isTooLong = (content: HTMLElement): boolean =>
    content.scrollHeight > content.clientHeight + 1;

/** Puts the code next to the options, unless its lines are too long for that. */
function putCodeBeside(content: HTMLElement, code: HTMLElement): void {
    content.classList.add('beside');
    if (code.scrollWidth > code.clientWidth + 1) content.classList.remove('beside');
}

export class FlipCard {
    get isTurned(): boolean {
        return card.classList.contains('flipped');
    }

    get isShown(): boolean {
        return !isHidden(container);
    }

    setShown(isShown: boolean): void {
        card.classList.remove('fly-away');
        setHidden(container, !isShown);
    }

    turn(): void {
        card.classList.add('flipped');
    }

    turnBack(): void {
        card.classList.remove('flipped');
    }

    /**
     * The next card, from the front.
     * @param fill - puts the question on it
     * @param pile - how many cards still lie below: 0, 1, or 2 for more
     */
    deal(fill: () => void, pile: number): void {
        // Only a card that was turned makes room for the next one; the first
        // one, and one that comes back unanswered, are simply there.
        const wasTurned = this.isTurned;
        card.classList.remove('flipped', 'fly-away');
        container.dataset['rest'] = String(pile);
        fill();
        this.fit();
        if (!wasTurned) return;
        card.classList.add('next-up');
        setTimeout(() => {
            card.classList.remove('next-up');
        }, NEXT_UP_MS);
    }

    /**
     * Makes a long card fit the window before it has to scroll: first the code
     * goes next to the options (the back follows the front, so the code stays
     * where it was), then everything gets tighter in two steps.
     */
    fit(): void {
        const content = this.isTurned ? back : front;
        content.classList.remove('beside', 'snug', 'tight');
        const code = content.querySelector<HTMLElement>('.card-code:not(.hidden)');
        const canStandBeside =
            content.clientWidth >= MIN_WIDTH_BESIDE &&
            content.querySelector('.options-container:not(.hidden)') !== null;
        const isWanted = this.isTurned ? front.classList.contains('beside') : isTooLong(content);
        if (code && canStandBeside && isWanted) putCodeBeside(content, code);
        for (const step of ['snug', 'tight']) {
            if (!isTooLong(content)) return;
            content.classList.add(step);
        }
        if (code && canStandBeside && isTooLong(content)) putCodeBeside(content, code);
    }

    /** The card gets another height with the window, and with the buttons below it. */
    keepFitting(): void {
        new ResizeObserver(() => {
            if (container.offsetParent) this.fit();
        }).observe(container);
    }

    /**
     * Arrow keys scroll a long card. The focus is on the buttons below it, so
     * the browser would scroll the page instead.
     * @returns whether there was something to scroll
     */
    scrollByKey(key: string): boolean {
        const content = this.isTurned ? back : front;
        if ((key !== 'ArrowDown' && key !== 'ArrowUp') || !isTooLong(content)) return false;
        content.scrollBy({
            top: (key === 'ArrowDown' ? 1 : -1) * content.clientHeight * SCROLL_SHARE,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
        return true;
    }

    /**
     * Until it has stopped moving. The transition itself says when, a timer
     * would only guess. Rejects when the turn is interrupted.
     */
    async moved(): Promise<void> {
        await Promise.all(card.getAnimations().map(({ finished }) => finished));
    }

    /**
     * Flies away, for example into the bar of the round.
     * @returns whether it arrived
     */
    async flyTo({ x, y }: Point): Promise<boolean> {
        const { left, top, width, height } = container.getBoundingClientRect();
        card.style.setProperty('--fly-x', `${x - (left + width / 2)}px`);
        card.style.setProperty('--fly-y', `${y - (top + height / 2)}px`);
        card.classList.add('fly-away');
        await Promise.allSettled(card.getAnimations().map(({ finished }) => finished));
        return card.classList.contains('fly-away');
    }

    /**
     * Does something once the next card has landed. Focusing the answer field
     * opens the keyboard on a phone, which must not resize the page before.
     */
    onceSettled(action: () => void): void {
        setTimeout(() => {
            if (!card.classList.contains('next-up')) {
                action();
                return;
            }
            const settled = new AbortController();
            const run = (): void => {
                if (settled.signal.aborted) return;
                settled.abort();
                action();
            };
            card.addEventListener('animationend', run, { signal: settled.signal });
            setTimeout(run, SETTLED_AFTER_MS);
        }, 0);
    }
}
