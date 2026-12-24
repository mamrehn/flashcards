/** How the live pages tell the theme script that they are shown on the board. */
export const BOARD_CLASS = 'on-board';
export const BOARD_EVENT = 'board-theme';

export function useBoardTheme(): void {
    document.documentElement.classList.add(BOARD_CLASS);
    document.dispatchEvent(new Event(BOARD_EVENT));
}
