/** A round can be played without a mouse. */
import type { StudySession } from './study-session.ts';

/** Space and Enter press these by themselves. */
const CONTROLS =
    'button, a[href], summary, [role="button"], [role="checkbox"], [role="radio"], [role="option"]';
/** They act once, however long they are held. The arrows may repeat: they scroll. */
const ACTS_ONCE = /^(?:Enter|Backspace|[\d A-Za-z])$/;

function isTyping(target: EventTarget | null): boolean {
    return target instanceof Element && target.matches('input, textarea, select');
}

/** Those of the browser and the system stay theirs. */
function isShortcut({ ctrlKey, metaKey, altKey, isComposing }: KeyboardEvent): boolean {
    return ctrlKey || metaKey || altKey || isComposing;
}

/** @param isInRound - whether a round is on the screen */
export function listenForKeys(session: StudySession, isInRound: () => boolean): void {
    document.addEventListener('keydown', (event) => {
        const { key, target } = event;
        if (isShortcut(event) || isTyping(target)) return;
        if (event.repeat && ACTS_ONCE.test(key) && isInRound()) {
            event.preventDefault();
            return;
        }
        const isOnControl = target instanceof Element && target.closest(CONTROLS) !== null;
        if (isOnControl && (key === ' ' || key === 'Enter')) return;
        if (key === '?') session.toggleHints();
        else if (isInRound() && session.press(event)) event.preventDefault();
    });
}
