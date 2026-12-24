/** From the full type size (1) to the smallest that is still legible (0), see quiz.css: --k. */
const STEPS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0] as const;
/** From here on a word may break before the type gets any smaller. */
const BREAKS_WORDS_FROM = 0.5;
const UPRIGHT_SIZE = 0.6;

/**
 * Finds the largest type size at which a question fits the board. An upright
 * screen scrolls instead.
 */
export function fitStage(stage: HTMLElement): void {
    const setSize = (step: number): void => {
        stage.style.setProperty('--k', String(step));
    };
    if (matchMedia('(max-aspect-ratio: 1/1)').matches) {
        setSize(UPRIGHT_SIZE);
        return;
    }
    const texts = [...stage.querySelectorAll('h1, .option-text, .host-match-item')];
    const isTooWide = (): boolean =>
        texts.some(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth + 1);
    stage.classList.add('whole-words');
    for (const step of STEPS) {
        setSize(step);
        if (step <= BREAKS_WORDS_FROM && isTooWide()) stage.classList.remove('whole-words');
        if (stage.scrollHeight <= stage.clientHeight + 1 && !isTooWide()) return;
    }
}
