import { byId, isHidden, setHidden } from '../../shared/dom.ts';

/** The preparation, and the boards of a quiz in their order. */
const SCREENS = [
    'host-setup',
    'qr-container',
    'host-question-display',
    'host-scoreboard',
    'host-results',
    'host-topics',
] as const;

export type Screen = (typeof SCREENS)[number];

export function showScreen(screen: Screen): void {
    for (const id of SCREENS) setHidden(byId(id, HTMLElement), id !== screen);
}

export function isScreenShown(screen: Screen): boolean {
    return !isHidden(byId(screen, HTMLElement));
}
