/** The privacy page: its arrow leads back to where the reader came from. */
import { byId } from '../shared/dom.ts';

/**
 * From another page of this site (e.g. the waiting room of the quiz) the reader
 * goes back there and keeps the session; otherwise the link leads to the start.
 */
function cameFromThisSite(): boolean {
    try {
        return new URL(document.referrer).origin === location.origin;
    } catch {
        return false;
    }
}

byId('back-link', HTMLAnchorElement).addEventListener('click', (event) => {
    if (!cameFromThisSite()) return;
    event.preventDefault();
    history.back();
});
