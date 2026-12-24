/**
 * The two links from the library: `?import=<id>` saves a deck, `?preview=<id>`
 * only shows it and saves nothing.
 */
import { loadLibraryImports, rememberLibraryImport } from '../../deck/library-imports.ts';
import { fetchDeckFile, fetchLibrary, type LibraryDeck } from '../../deck/library-manifest.ts';
import { readDeckFile } from '../../deck/deck-files.ts';
import type { DeckCard } from '../deck-card.ts';
import { showError, showMessage } from '../messages.ts';
import type { StudyData } from '../study-data.ts';
import { STORAGE_FULL } from './file-import.ts';
import { findDecks, type FoundDeck } from './found-decks.ts';

export interface LibraryLinkEvents {
    /** Decks were added or replaced. */
    readonly onImported: (names: readonly string[]) => void;
    /** @param importUrl - where the deck can be imported */
    readonly onPreview: (cards: readonly DeckCard[], title: string, importUrl: string) => void;
}

/** Reloading must not repeat what the link did. */
function forgetLink(): void {
    history.replaceState({}, '', 'cards.html');
}

/** The id of the deck that is previewed; null outside a preview. */
export function previewedDeck(): string | null {
    return new URLSearchParams(location.search).get('preview');
}

const cardCountOf = (decks: readonly FoundDeck[]): number =>
    decks.reduce((sum, { deck }) => sum + deck.cards.length, 0);

/** @returns undefined when the library has no such deck */
async function findLibraryDeck(id: string): Promise<LibraryDeck | undefined> {
    const { decks } = await fetchLibrary();
    return decks.find((deck) => deck.id === id);
}

async function loadDecks(deck: LibraryDeck): Promise<readonly FoundDeck[]> {
    const files = await readDeckFile(await fetchDeckFile(deck));
    const name = deck.filename.replace(/\.(?:zip|json)$/i, '');
    return findDecks(files, deck.meta ?? { name }).decks;
}

/** Was an older copy imported before? Then this is an update. */
function describeImport({ id, version }: LibraryDeck): string {
    const previous = Object.values(loadLibraryImports()).find(({ libraryId }) => libraryId === id);
    if (!previous?.libraryVersion) return 'importiert';
    return previous.libraryVersion === version
        ? 'ist bereit'
        : 'aktualisiert, dein Fortschritt bleibt erhalten';
}

export class LibraryLink {
    readonly #data: StudyData;
    readonly #events: LibraryLinkEvents;

    constructor(data: StudyData, events: LibraryLinkEvents) {
        this.#data = data;
        this.#events = events;
    }

    /** Follows the link that the page was opened with, if there is one. */
    async follow(): Promise<void> {
        const importedId = new URLSearchParams(location.search).get('import');
        const id = importedId ?? previewedDeck();
        if (!id) return;
        const isPreview = importedId === null;
        try {
            const deck = await findLibraryDeck(id);
            if (deck) {
                const decks = await loadDecks(deck);
                if (isPreview) this.#preview(deck, decks);
                else this.#import(deck, decks);
                return;
            }
            showError(`Bibliotheks-Deck „${id}“ wurde nicht gefunden.`);
        } catch (error) {
            console.error('Could not follow the link from the library:', error);
            showError(
                isPreview
                    ? 'Vorschau konnte nicht geladen werden.'
                    : 'Bibliotheks-Deck konnte nicht importiert werden.'
            );
        }
        forgetLink();
    }

    /** The address stays, so reloading shows the preview again. */
    #preview({ id, title }: LibraryDeck, decks: readonly FoundDeck[]): void {
        const cards = decks.flatMap(({ name, deck }) =>
            deck.cards.map((card) => ({ card, deck: name }))
        );
        if (cards.length === 0) {
            showError('Keine gültigen Karten in der Vorschau gefunden.');
            forgetLink();
            return;
        }
        const importUrl = `cards.html?import=${encodeURIComponent(id)}`;
        this.#events.onPreview(cards, `Vorschau — ${title}`, importUrl);
    }

    #import(libraryDeck: LibraryDeck, decks: readonly FoundDeck[]): void {
        forgetLink();
        if (decks.length === 0) {
            showError('Keine gültigen Karten im Bibliotheks-Deck gefunden.');
            return;
        }
        // The first one that doesn't fit ends it.
        const failed = decks.findIndex(({ name, deck }) => !this.#data.importDeck(name, deck));
        const names = decks.map(({ name }) => name);
        if (failed !== -1) {
            // Not remembered as imported: the library keeps offering this version.
            showError(STORAGE_FULL);
            this.#events.onImported(names.slice(0, failed));
            return;
        }
        const outcome = describeImport(libraryDeck);
        try {
            rememberLibraryImport(libraryDeck, names);
        } catch (error) {
            console.warn('Could not remember where the deck is from:', error);
        }
        this.#events.onImported(names);
        showMessage(`„${libraryDeck.title}“ ${outcome} (${cardCountOf(decks)} Karten).`);
    }
}
