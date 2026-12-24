/** Which part of the study app is shown, with its title and the way back. */
import { byId, setHidden } from '../shared/dom.ts';
import { deckIcon } from '../shared/icons.ts';
import { previewedDeck } from './files/library-link.ts';

const elements = {
    title: byId('app-title', HTMLElement),
    sign: byId('deck-sign', HTMLElement),
    back: byId('back-link', HTMLAnchorElement),
    /** The picker and the hub share a place. */
    start: byId('file-input-container', HTMLElement),
    upload: byId('upload-section', HTMLElement),
    decks: byId('saved-decks-container', HTMLElement),
    hub: byId('progress-view', HTMLElement),
    round: byId('app-content', HTMLElement),
    book: byId('book-view', HTMLElement),
};

const SIGN_PX = 24;

export type Screen = 'picker' | 'hub' | 'round' | 'book';

export interface Heading {
    readonly title: string;
    /** What the deck is about, to choose its sign; none without. */
    readonly words?: string;
}

interface WayBack {
    readonly url: string;
    readonly label: string;
}

function wayBackFrom(screen: Screen): WayBack {
    if (screen === 'picker') return { url: 'index.html', label: 'Zur Startseite' };
    const preview = previewedDeck();
    // A preview was opened from the library, so back means back there.
    return screen === 'book' && preview
        ? {
              url: `library.html?deck=${encodeURIComponent(preview)}`,
              label: 'Zurück zur Bibliothek',
          }
        : { url: 'cards.html', label: 'Zur Deck-Auswahl' };
}

export class Screens {
    #current: Screen = 'picker';

    /** @param onLeaveHub - the one screen that is left without loading the page anew */
    constructor(onLeaveHub: () => void) {
        elements.back.addEventListener('click', (event) => {
            if (this.#current !== 'hub') return;
            event.preventDefault();
            onLeaveHub();
        });
    }

    get current(): Screen {
        return this.#current;
    }

    /** @param heading - without one, the title stays */
    show(screen: Screen, heading?: Heading): void {
        this.#current = screen;
        elements.start.hidden = screen !== 'picker' && screen !== 'hub';
        setHidden(elements.upload, screen === 'hub');
        setHidden(elements.decks, screen === 'hub');
        setHidden(elements.hub, screen !== 'hub');
        setHidden(elements.round, screen !== 'round');
        setHidden(elements.book, screen !== 'book');

        const { url, label } = wayBackFrom(screen);
        elements.back.href = url;
        elements.back.title = label;
        elements.back.setAttribute('aria-label', label);
        if (!heading) return;
        const { title, words } = heading;
        elements.title.textContent = title;
        elements.sign.replaceChildren(...(words ? [deckIcon(words, SIGN_PX)] : []));
    }
}
