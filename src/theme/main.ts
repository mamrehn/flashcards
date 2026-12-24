/**
 * The colour scheme, applied before the page is drawn: this script runs in the
 * <head>, apart from the page's own one.
 */
import { BOARD_CLASS, BOARD_EVENT } from './board.ts';

type Choice = 'system' | 'light' | 'dark';

const PAGE_KEY = 'flashcards-theme';
const BOARD_KEY = 'flashcards-theme-board';
const TRANSITION_MS = 350;

/** The order in which the button goes through them, as in the style guide (§ 2.8). */
const CHOICES: readonly Choice[] = ['system', 'light', 'dark'];
const WORDS: Readonly<Record<Choice, string>> = {
    system: 'automatisch',
    light: 'hell',
    dark: 'dunkel',
};
/** Half-filled circle, sun, moon: the sign shows the choice, not the colours. */
const SIGNS: Readonly<Record<Choice, string>> = {
    system: 'M12 3a9 9 0 1 0 0 18zm0 0a9 9 0 0 1 0 18',
    light: 'M12 5.5v-3m0 19v-3m6.5-6.5h3m-19 0h3m11.1-4.6 2.1-2.1M5.3 18.7l2.1-2.1m0-9.2L5.3 5.3m13.4 13.4-2.1-2.1M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8',
    dark: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5',
};

const systemIsDark = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;

/**
 * The quiz on the classroom board: light unless the teacher chose dark for the
 * board itself. Their choice for the other pages stays as it is (a lit room
 * washes out dark slides).
 */
const isOnBoard = (): boolean => root.classList.contains(BOARD_CLASS);
const storageKey = (): string => (isOnBoard() ? BOARD_KEY : PAGE_KEY);

/** What the user chose. Nothing yet: like the system, the board light. */
function currentChoice(): Choice {
    const stored = localStorage.getItem(storageKey());
    const unset = isOnBoard() ? 'light' : 'system';
    return CHOICES.find((choice) => choice === stored) ?? unset;
}

function updateToggle(choice: Choice): void {
    const button = document.querySelector<HTMLButtonElement>('.theme-toggle');
    if (!button) return;
    button.querySelector('path')?.setAttribute('d', SIGNS[choice]);
    button.title = `Farbschema: ${WORDS[choice]}`;
    button.setAttribute('aria-label', `Farbschema wechseln, jetzt ${WORDS[choice]}`);
}

function applyTheme(choice: Choice): void {
    const systemTheme = systemIsDark.matches ? 'dark' : 'light';
    root.dataset['theme'] = choice === 'system' ? systemTheme : choice;
    updateToggle(choice);
    // The browser bar continues the page colour (each mode has its own).
    const pageColour = getComputedStyle(root).getPropertyValue('--mode-page').trim();
    if (!pageColour) return;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pageColour);
}

/** One step further: automatisch, hell, dunkel. */
function switchTheme(): void {
    const next = CHOICES[(CHOICES.indexOf(currentChoice()) + 1) % CHOICES.length] ?? 'system';
    root.classList.add('theme-transition');
    applyTheme(next);
    localStorage.setItem(storageKey(), next);
    setTimeout(() => {
        root.classList.remove('theme-transition');
    }, TRANSITION_MS);
}

function addToggleButton(): void {
    const button = document.createElement('button');
    button.className = 'theme-toggle';
    button.type = 'button';
    button.innerHTML =
        '<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path></path></svg>';
    button.addEventListener('click', switchTheme);
    // Pages with a header offer a slot so the button sits inside it instead of
    // floating over the header text (which it covered on phones).
    const slot = document.querySelector('[data-theme-toggle-slot]');
    button.classList.toggle('theme-toggle--inline', slot !== null);
    (slot ?? document.body).append(button);
    updateToggle(currentChoice());
}

applyTheme(currentChoice());
document.addEventListener(BOARD_EVENT, () => {
    applyTheme(currentChoice());
});
// Follow the system live while nothing else is chosen.
systemIsDark.addEventListener('change', () => {
    if (currentChoice() === 'system') applyTheme('system');
});
document.addEventListener('DOMContentLoaded', addToggleButton);
