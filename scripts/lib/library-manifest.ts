/** Describes the decks in decks/ for the library page: titles, topics, counts, versions. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { type Card, cardType, isPoolOnly } from '../../src/deck/card.ts';
import { type DeckMeta, parseDeckMeta } from '../../src/deck/deck.ts';
import {
    type LibraryCategory,
    type LibraryDeck,
    type LibraryManifest,
    MANIFEST_TYPES,
    type ManifestType,
} from '../../src/deck/library-manifest.ts';
import { parseDeckCards } from '../../src/deck/parse-card.ts';
import { isPlainObject, parseJson } from '../../src/shared/json.ts';

interface DeckEntry {
    readonly name: string;
    readonly content: string;
}

interface CategoryCount {
    count: number;
    readonly types: Partial<Record<ManifestType, number>>;
}

const MANIFEST_FILE = 'manifest.json';
const DESCRIPTION_FILE = 'longdescription.md';

/**
 * Files that may be published. Private ones start with `_` (e.g. class rosters
 * with photos), retired ones are kept locally as `<name>__old_archived.zip`.
 */
export function isPublicDeck(filename: string): boolean {
    return (
        /\.(?:zip|json)$/i.test(filename) &&
        filename.toLowerCase() !== 'library.json' &&
        !filename.startsWith('_') &&
        !filename.includes('__old_archived')
    );
}

function slugify(text: string): string {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replaceAll(/[\u{300}-\u{36F}]/gu, '')
        .replaceAll('ß', 'ss')
        .split(/[^\da-z]+/)
        .filter(Boolean)
        .join('-');
}

/** The card files and descriptions of a deck: a ZIP, or a single JSON file. */
async function readEntries(filename: string, file: Buffer): Promise<DeckEntry[]> {
    if (!filename.toLowerCase().endsWith('.zip')) {
        return [{ name: filename, content: file.toString('utf8') }];
    }
    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files).filter(
        ({ dir, name }) => !dir && /\.(?:json|md)$/i.test(name)
    );
    return Promise.all(
        entries.map(async (entry) => ({
            name: entry.name,
            content: await entry.async('string'),
        }))
    );
}

/** What the author says about the deck; card files of older decks say it themselves. */
function describe(entries: readonly DeckEntry[]): {
    readonly meta: DeckMeta | null;
    readonly longDescription: string | undefined;
} {
    const contentOf = (file: string): string | undefined =>
        entries.find(({ name }) => path.posix.basename(name).toLowerCase() === file)?.content;
    const manifest = parseJson(contentOf(MANIFEST_FILE) ?? '');
    const inline = isPlainObject(manifest) ? manifest['longDescription'] : undefined;
    const metas = [manifest, ...cardFiles(entries).map(({ content }) => parseJson(content))].map(
        (file) => (isPlainObject(file) ? parseDeckMeta(file['meta']) : null)
    );
    const description = [inline, contentOf(DESCRIPTION_FILE)].find(
        (text): text is string => typeof text === 'string' && text.trim() !== ''
    );
    return { meta: metas.find((meta) => meta !== null) ?? null, longDescription: description };
}

function cardFiles(entries: readonly DeckEntry[]): DeckEntry[] {
    return entries.filter(
        ({ name }) => name.endsWith('.json') && path.posix.basename(name) !== MANIFEST_FILE
    );
}

/** All cards the files hold, and the ones that can be asked. */
function readCards(entries: readonly DeckEntry[]): { given: number; cards: Card[] } {
    const files = cardFiles(entries).map(({ content }) => parseJson(content));
    const given = files.map((file) =>
        isPlainObject(file) && Array.isArray(file['cards']) ? file['cards'].length : 0
    );
    return {
        given: given.reduce((sum, count) => sum + count, 0),
        // Names without a picture only serve as distractors.
        cards: files.flatMap((file) => parseDeckCards(file)).filter((card) => !isPoolOnly(card)),
    };
}

function countTypes(cards: readonly Card[]): Record<ManifestType, number> {
    const counts = { text: 0, multipleChoice: 0, matching: 0, identify: 0 };
    for (const card of cards) counts[MANIFEST_TYPES[cardType(card)]]++;
    return counts;
}

/** Independent of the language, unlike localeCompare. */
function byCodeUnit(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

/** The largest first; the same order every time, so the file only changes with the decks. */
function countCategories(cards: readonly Card[]): LibraryCategory[] {
    const counts = new Map<string, CategoryCount>();
    for (const card of cards) {
        const type = MANIFEST_TYPES[cardType(card)];
        const names = (card.categories ?? []).map((category) => category.trim());
        for (const name of names) {
            const entry = counts.get(name) ?? { count: 0, types: {} };
            entry.count++;
            entry.types[type] = (entry.types[type] ?? 0) + 1;
            counts.set(name, entry);
        }
    }
    return [...counts]
        .map(([name, { count, types }]) => ({ name, count, types }))
        .toSorted((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de'));
}

async function describeDeck(filename: string, file: Buffer): Promise<LibraryDeck> {
    const entries = await readEntries(filename, file);
    const { meta, longDescription } = describe(entries);
    const { given, cards } = readCards(entries);
    const baseName = filename.replace(/\.(?:zip|json)$/i, '');
    return {
        id: slugify(baseName),
        filename,
        title: meta?.name ?? baseName,
        meta,
        version: createHash('sha256').update(file).digest('hex').slice(0, 12),
        size: file.length,
        questionCount: cards.length,
        invalidCount: given - cards.length,
        types: countTypes(cards),
        categories: countCategories(cards),
        sourceFiles: entries.map(({ name }) => name).toSorted(byCodeUnit),
        ...(longDescription === undefined ? {} : { longDescription }),
    };
}

/** @throws {Error} when two files end up with the same id, which is part of their address */
export async function describeLibrary(decksDirectory: string): Promise<LibraryManifest> {
    const filenames = await readdir(decksDirectory);
    const decks = await Promise.all(
        filenames
            .filter((name) => isPublicDeck(name))
            .toSorted(byCodeUnit)
            .map(async (name) =>
                describeDeck(name, await readFile(path.join(decksDirectory, name)))
            )
    );
    const ids = decks.map(({ id }) => id);
    const twice = decks.find(({ id }, index) => ids.indexOf(id) !== index);
    if (twice) throw new Error(`Duplicate deck id "${twice.id}": rename ${twice.filename}`);
    return { deckCount: decks.length, decks };
}
