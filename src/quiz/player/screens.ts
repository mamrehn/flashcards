import { byId, isHidden, setHidden } from '../../shared/dom.ts';
import { flyIn } from '../pieces.ts';

const SCREENS = [
    'join-form',
    'waiting-room',
    'player-question',
    'player-result',
    'player-final-result',
] as const;

type Screen = (typeof SCREENS)[number];

const FLYING: ReadonlySet<Screen> = new Set([
    'player-question',
    'player-result',
    'player-final-result',
]);

export function showScreen(screen: Screen): void {
    for (const id of SCREENS) setHidden(byId(id, HTMLElement), id !== screen);
    if (!FLYING.has(screen)) return;
    flyIn(byId(screen, HTMLElement));
    scrollTo(0, 0);
}

export function isScreenShown(screen: Screen): boolean {
    return !isHidden(byId(screen, HTMLElement));
}
