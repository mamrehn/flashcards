/**
 * The start page. Starting to learn is worth celebrating: choosing a mode fires
 * confetti from the chosen card and goes there once the burst has peaked.
 */
import { pop } from '../shared/confetti.ts';
import { byId, isPlainClick, prefersReducedMotion } from '../shared/dom.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';

const SECOND_BURST_MS = 180;
const CELEBRATION_MS = 1250;

function celebrateAndGo(link: HTMLAnchorElement): void {
    // Without confetti there is nothing to wait for.
    if (prefersReducedMotion()) {
        location.assign(link.href);
        return;
    }
    pop(link);
    setTimeout(() => {
        pop(link);
    }, SECOND_BURST_MS);
    setTimeout(() => {
        location.assign(link.href);
    }, CELEBRATION_MS);
}

for (const link of [byId('study-btn', HTMLAnchorElement), byId('quiz-btn', HTMLAnchorElement)]) {
    link.addEventListener('click', (event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        celebrateAndGo(link);
    });
}

registerServiceWorker();
