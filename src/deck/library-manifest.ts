/** decks/library.json: what the library offers. Written by scripts/build-library-manifest.ts. */
import type { CardType } from './card.ts';
import type { DeckMeta } from './deck.ts';

/** The card types under their names in the manifest. */
export const MANIFEST_TYPES = {
    mc: 'multipleChoice',
    text: 'text',
    matching: 'matching',
    identify: 'identify',
} as const satisfies Record<CardType, string>;

export type ManifestType = (typeof MANIFEST_TYPES)[CardType];

export interface LibraryCategory {
    readonly name: string;
    readonly count: number;
    /** Types that do not occur are left out. */
    readonly types: Readonly<Partial<Record<ManifestType, number>>>;
}

export interface LibraryDeck {
    readonly id: string;
    readonly filename: string;
    readonly title: string;
    readonly meta: DeckMeta | null;
    /** Changes with the file: tells whether a saved copy is out of date. */
    readonly version: string;
    /** In bytes. */
    readonly size: number;
    readonly questionCount: number;
    /** Cards of the file that can't be used. */
    readonly invalidCount: number;
    readonly types: Readonly<Record<ManifestType, number>>;
    readonly categories: readonly LibraryCategory[];
    readonly sourceFiles: readonly string[];
    /** Markdown. */
    readonly longDescription?: string;
}

export interface LibraryManifest {
    readonly deckCount: number;
    readonly decks: readonly LibraryDeck[];
}

const MANIFEST_URL = 'decks/library.json';

export async function fetchLibrary(): Promise<LibraryManifest> {
    // Asks the server each time, so a new deck shows up at once.
    const response = await fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`The library answered HTTP ${response.status}`);
    // Written by our own build, in exactly this shape.
    return (await response.json()) as LibraryManifest;
}

/** The address of a deck file. The version keeps old copies out of the caches. */
function deckFileUrl({ filename, version }: LibraryDeck): string {
    return `decks/${encodeURIComponent(filename)}?v=${encodeURIComponent(version)}`;
}

export async function fetchDeckFile(deck: LibraryDeck): Promise<File> {
    const response = await fetch(deckFileUrl(deck));
    if (!response.ok) throw new Error(`The deck answered HTTP ${response.status}`);
    return new File([await response.blob()], deck.filename);
}
