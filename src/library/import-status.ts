import { type LibraryImports, loadLibraryImports } from '../deck/library-imports.ts';
import type { LibraryDeck } from '../deck/library-manifest.ts';
import { loadSavedDecks, type SavedDecks } from '../deck/saved-decks.ts';

/** Whether a deck was imported on this device, and which version. */
export type ImportStatus = 'missing' | 'current' | 'outdated';

/** What this device has saved, as far as the library is concerned. */
export interface DeviceDecks {
    readonly saved: SavedDecks;
    readonly imports: LibraryImports;
}

export function readDeviceDecks(): DeviceDecks {
    let saved: SavedDecks = {};
    try {
        saved = loadSavedDecks();
    } catch {
        // No storage at all: nothing was imported.
    }
    return { saved, imports: loadLibraryImports() };
}

/**
 * An import counts only while its deck still exists, so a deck deleted in the
 * study app no longer shows as loaded. Imports are kept under the name of the
 * saved deck; those of an earlier version of the library under its title.
 */
export function importStatus(
    { id, title, version }: Pick<LibraryDeck, 'id' | 'title' | 'version'>,
    { saved, imports }: DeviceDecks
): ImportStatus {
    const isTitleSaved = Object.values(saved).some(({ meta }) => meta?.name === title);
    const versions = Object.entries(imports)
        .filter(([name, { libraryId }]) => {
            const exists = Object.hasOwn(saved, name) || (name === title && isTitleSaved);
            return libraryId === id && exists;
        })
        .map(([, { libraryVersion }]) => libraryVersion);
    if (versions.length === 0) return 'missing';
    // One outdated part of a deck with several files makes all of it outdated.
    return versions.every((imported) => imported === version) ? 'current' : 'outdated';
}
