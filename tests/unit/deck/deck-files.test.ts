/** What a deck comes in: JSON files and ZIP archives. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { isDeckFile, readDeckFile } from '../../../src/deck/deck-files.ts';

/** An archive with these files, as a browser would hand it over. */
async function zipOf(files: Record<string, string>): Promise<File> {
    // Like a <script>: it leaves its global behind.
    // eslint-disable-next-line sonarjs/code-eval -- our own copy in vendor/
    runInThisContext(readFileSync('vendor/jszip-3.10.1.min.js', 'utf8'));
    assert.ok(globalThis.JSZip);
    const archive = new globalThis.JSZip();
    for (const [name, text] of Object.entries(files)) archive.file(name, text);
    return new File([await archive.generateAsync({ type: 'arraybuffer' })], 'karten.zip');
}

const readJson = (text: string) => readDeckFile(new File([text], 'netze.json'));

describe('a file with cards', () => {
    test('is known by its name or its type', () => {
        assert.equal(isDeckFile(new File([], 'Netze.JSON')), true);
        assert.equal(isDeckFile(new File([], 'Netze.zip')), true);
        assert.equal(isDeckFile(new File([], 'Netze', { type: 'application/json' })), true);
        assert.equal(isDeckFile(new File([], 'Netze.pdf', { type: 'application/pdf' })), false);
    });

    test('can be a single deck; what is no JSON has no content', async () => {
        assert.deepEqual(await readJson('{"cards":[]}'), [
            { name: 'netze.json', content: { cards: [] } },
        ]);
        assert.deepEqual(await readJson('kein JSON'), [{ name: 'netze.json', content: undefined }]);
    });

    test('can be an archive: folders and other files do not matter', async () => {
        const file = await zipOf({
            'karten/netze.json': '[1]',
            'karten/bild.png': 'x',
            'kaputt.json': '{',
        });
        assert.deepEqual(await readDeckFile(file), [
            { name: 'netze.json', content: [1] },
            { name: 'kaputt.json', content: undefined },
        ]);
    });

    test('a damaged archive is an error, not an empty deck', async () => {
        await zipOf({});
        await assert.rejects(readDeckFile(new File(['no archive'], 'karten.zip')));
    });
});
