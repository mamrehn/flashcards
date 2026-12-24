/**
 * The library: a grid of decks and a page for each one (?deck=<id>).
 *
 * Importing and updating always goes through the study app (cards.html?import=),
 * which checks the cards and keeps what is known about the deck. This page only
 * reads that to show which decks are already on this device.
 */
import { fetchLibrary, type LibraryManifest } from '../deck/library-manifest.ts';
import { byId, isPlainClick, make, setHidden } from '../shared/dom.ts';
import { drawStaticIcons } from '../shared/icons.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';
import { deckCard } from './deck-card.ts';
import { deckDetail, unknownDeck } from './deck-detail.ts';
import { FilterPanel } from './filter-panel.ts';
import { LibraryFilter } from './filters.ts';
import { importStatus, readDeviceDecks } from './import-status.ts';

const elements = {
    loading: byId('loading-state', HTMLElement),
    error: byId('error-state', HTMLElement),
    myDecks: byId('my-decks-link', HTMLAnchorElement),
    gridView: byId('grid-view', HTMLElement),
    grid: byId('deck-grid', HTMLElement),
    empty: byId('empty-state', HTMLElement),
    search: byId('library-search', HTMLInputElement),
    detailView: byId('detail-view', HTMLElement),
    detail: byId('detail-content', HTMLElement),
    back: byId('back-to-grid', HTMLAnchorElement),
};

const PAGE_TITLE = document.title;

class LibraryPage {
    readonly #manifest: LibraryManifest;
    readonly #filter: LibraryFilter;
    readonly #panel: FilterPanel;

    constructor(manifest: LibraryManifest) {
        this.#manifest = manifest;
        this.#filter = new LibraryFilter(manifest.decks);
        this.#panel = new FilterPanel(this.#filter, () => {
            this.#renderGrid();
        });
        elements.search.addEventListener('input', () => {
            this.#filter.text = elements.search.value;
            this.#renderGrid();
        });
        elements.back.addEventListener('click', (event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            this.#goTo('library.html');
        });
        addEventListener('popstate', () => {
            this.show();
        });
    }

    /** Shows what the address asks for: a single deck, or all of them. */
    show(): void {
        const id = new URLSearchParams(location.search).get('deck');
        setHidden(elements.gridView, Boolean(id));
        setHidden(elements.detailView, !id);
        if (id) this.#showDeck(id);
        else this.#showGrid();
    }

    #goTo(url: string): void {
        history.pushState({}, '', url);
        this.show();
    }

    #showGrid(): void {
        document.title = PAGE_TITLE;
        this.#renderGrid();
    }

    #showDeck(id: string): void {
        const deck = this.#manifest.decks.find((candidate) => candidate.id === id);
        if (!deck) {
            elements.detail.replaceChildren(unknownDeck());
            return;
        }
        document.title = `${deck.title} – ${PAGE_TITLE}`;
        elements.detail.replaceChildren(...deckDetail(deck, importStatus(deck, readDeviceDecks())));
    }

    #renderGrid(): void {
        this.#panel.render();
        const device = readDeviceDecks();
        const cards = this.#filter.visible.map((deck) =>
            deckCard(deck, importStatus(deck, device), (url) => {
                this.#goTo(url);
                scrollTo(0, 0);
            })
        );
        elements.grid.replaceChildren(...cards);
        setHidden(elements.empty, cards.length > 0);
        if (cards.length === 0) this.#renderEmptyState();
    }

    #renderEmptyState(): void {
        if (!this.#filter.isActive) {
            elements.empty.textContent = 'Keine Decks in der Bibliothek gefunden.';
            return;
        }
        const reset = make('a', '', 'Filter zurücksetzen');
        reset.href = '#';
        reset.addEventListener('click', (event) => {
            event.preventDefault();
            this.#filter.clearFacets();
            this.#filter.text = '';
            elements.search.value = '';
            this.#renderGrid();
        });
        elements.empty.replaceChildren('Keine Decks passen zu den aktiven Filtern. ', reset);
    }
}

async function start(): Promise<void> {
    // A way back to the study app once there is something to study.
    elements.myDecks.hidden = Object.keys(readDeviceDecks().saved).length === 0;
    try {
        new LibraryPage(await fetchLibrary()).show();
    } catch (error) {
        console.error('Failed to load the library:', error);
        elements.error.textContent =
            'Bibliothek konnte nicht geladen werden. Bitte später erneut versuchen.';
        setHidden(elements.error, false);
    } finally {
        setHidden(elements.loading, true);
    }
}

drawStaticIcons();
registerServiceWorker();
// Only then the deferred vendor scripts are there.
document.addEventListener('DOMContentLoaded', () => void start());
