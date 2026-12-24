import { byId, setHidden } from '../shared/dom.ts';

/** The first screen of both live pages and the sides one can take. */
export type View = 'role-selection' | 'host-view' | 'player-view';

export function showView(view: View): void {
    for (const element of document.querySelectorAll('.view')) {
        element.classList.toggle('active', element.id === view);
    }
    const isStart = view === 'role-selection';
    setHidden(byId('role-selection', HTMLElement), !isStart);
    // Only on the first screen: nobody leaves a running session by accident.
    setHidden(byId('privacy-footer', HTMLElement), !isStart);
}

/** In a room the way back to the start page is hidden: it is too easily tapped. */
export function setInRoom(isInRoom: boolean): void {
    document.body.classList.toggle('player-in-game', isInRoom);
}
