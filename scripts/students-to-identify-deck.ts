/**
 * Makes a deck of faces and names from the roster of a class.
 *
 * Private data: both files start with `_`, so git ignores them and the build
 * leaves them out. A roster with photos must never be committed or published.
 *
 * Usage: node scripts/students-to-identify-deck.ts [_students.json] [outfile]
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rosterDeck } from './lib/roster-deck.ts';

const ROOT = path.join(import.meta.dirname, '..');
const [rosterFile = path.join(ROOT, '_students.json'), deckFile] = process.argv.slice(2);

const roster: unknown = JSON.parse(await readFile(rosterFile, 'utf8'));
const deck = rosterDeck(roster);
const className = (deck.meta.name ?? '').replaceAll(/[^\w-]+/g, '_');
const target = path.resolve(deckFile ?? path.join(ROOT, 'decks', `_${className}_Namen.json`));
await writeFile(target, `${JSON.stringify(deck, null, 2)}\n`);

const withoutPhoto = deck.cards.filter(({ media }) => media === null);
console.log(
    `Wrote ${deck.cards.length} cards, ${deck.cards.length - withoutPhoto.length} with a photo, to ${path.relative(ROOT, target)}`
);
if (withoutPhoto.length > 0) {
    const names = withoutPhoto.map(({ labels }) => Object.values(labels).join(' '));
    console.log(`Without a photo, only names among the answers: ${names.join(', ')}`);
}
