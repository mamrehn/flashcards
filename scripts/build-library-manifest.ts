/** Writes decks/library.json for the decks in decks/, private ones left out. */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describeLibrary } from './lib/library-manifest.ts';

const DECKS = path.join(import.meta.dirname, '..', 'decks');

const manifest = await describeLibrary(DECKS);
for (const { filename, questionCount, categories, version } of manifest.decks) {
    console.log(
        `  ${filename}: ${questionCount} questions, ${categories.length} categories, v${version}`
    );
}
await writeFile(path.join(DECKS, 'library.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote decks/library.json (${manifest.deckCount} decks)`);
