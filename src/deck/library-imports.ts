/** Which decks on this device came from the library, and in which version. */
import { isPlainObject, parseJson } from '../shared/json.ts';
import type { LibraryDeck } from './library-manifest.ts';

const STORAGE_KEY = 'flashcardLibraryMeta';

interface LibraryImport {
    readonly libraryId: string;
    readonly libraryVersion: string | null;
    readonly importedAt: string;
}

/** By the name of the saved deck. */
export type LibraryImports = Readonly<Record<string, LibraryImport>>;

function parseImport(raw: unknown): LibraryImport | null {
    if (!isPlainObject(raw) || typeof raw['libraryId'] !== 'string') return null;
    const { libraryId, libraryVersion, importedAt } = raw;
    return {
        libraryId,
        libraryVersion: typeof libraryVersion === 'string' ? libraryVersion : null,
        importedAt: typeof importedAt === 'string' ? importedAt : '',
    };
}

export function loadLibraryImports(): LibraryImports {
    let stored: unknown;
    try {
        stored = parseJson(localStorage.getItem(STORAGE_KEY) ?? '{}');
    } catch {
        // No storage at all: nothing was imported.
    }
    return isPlainObject(stored)
        ? Object.fromEntries(
              Object.entries(stored)
                  .map(([name, raw]) => [name, parseImport(raw)] as const)
                  .filter((entry): entry is [string, LibraryImport] => entry[1] !== null)
          )
        : {};
}

/** Remembers where these saved decks came from. Throws when the storage is full. */
export function rememberLibraryImport(
    { id, version }: LibraryDeck,
    deckNames: readonly string[]
): void {
    const imported: LibraryImport = {
        libraryId: id,
        libraryVersion: version,
        importedAt: new Date().toISOString(),
    };
    const imports: Record<string, LibraryImport> = { ...loadLibraryImports() };
    for (const name of deckNames) imports[name] = imported;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(imports));
}
