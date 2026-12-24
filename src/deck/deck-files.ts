/** Reads what a deck comes in: a JSON file, or a ZIP archive with several of them. */
import { parseJson } from '../shared/json.ts';

/** In a ZIP archive: says what the deck is about and has no cards. */
export const MANIFEST_FILE = 'manifest.json';

export interface JsonFile {
    /** Without the folders inside the archive. */
    readonly name: string;
    /** Undefined when it is no JSON. */
    readonly content: unknown;
}

function isKind(file: File, kind: 'json' | 'zip'): boolean {
    return file.type === `application/${kind}` || file.name.toLowerCase().endsWith(`.${kind}`);
}

export const isZipFile = (file: File): boolean => isKind(file, 'zip');
export const isDeckFile = (file: File): boolean => isZipFile(file) || isKind(file, 'json');

async function unzip(file: File): Promise<JsonFile[]> {
    const { JSZip } = globalThis;
    if (!JSZip) throw new Error('JSZip is not loaded');
    const { files } = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(files).filter(
        ({ dir, name }) => !dir && name.toLowerCase().endsWith('.json')
    );
    return Promise.all(
        entries.map(async (entry) => ({
            name: entry.name.split('/').at(-1) ?? entry.name,
            content: parseJson(await entry.async('string')),
        }))
    );
}

/** @throws {Error} when an archive can't be opened */
export async function readDeckFile(file: File): Promise<JsonFile[]> {
    return isZipFile(file)
        ? unzip(file)
        : [{ name: file.name, content: parseJson(await file.text()) }];
}
