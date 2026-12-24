/** The scripts that write decks and their list. All people are invented. */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import JSZip from 'jszip';
import { describeLibrary, isPublicDeck } from '../../../scripts/lib/library-manifest.ts';
import { rosterDeck } from '../../../scripts/lib/roster-deck.ts';
import { parseDeckCards } from '../../../src/deck/parse-card.ts';

async function folder(
    t: TestContext,
    files: Readonly<Record<string, string | Uint8Array>>
): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), 'decks-'));
    t.after(() => rm(directory, { recursive: true }));
    await Promise.all(
        Object.entries(files).map(([name, content]) =>
            writeFile(path.join(directory, name), content)
        )
    );
    return directory;
}

describe('the list of the library', () => {
    test('private and retired decks are never published', () => {
        assert.ok(isPublicDeck('netze.zip'));
        for (const name of ['_klasse.json', 'alt__old_archived.zip', 'library.json', 'a.txt']) {
            assert.ok(!isPublicDeck(name), name);
        }
    });

    test('counts what can be asked, by type and category', async (t) => {
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify({ meta: { name: 'Netze' } }));
        zip.file('longDescription.md', '# Worum es geht');
        zip.file(
            'eins.json',
            JSON.stringify({
                cards: [
                    { question: 'A?', answer: 'a', categories: ['Routing'] },
                    { question: 'B?', options: ['a'], correct: [0], categories: ['Routing'] },
                    { question: 'Kaputt?' },
                ],
            })
        );
        const { deckCount, decks } = await describeLibrary(
            await folder(t, {
                'Über Netze.zip': await zip.generateAsync({ type: 'uint8array' }),
                '_privat.json': '{}',
            })
        );
        assert.equal(deckCount, 1);
        assert.partialDeepStrictEqual(decks[0], {
            id: 'uber-netze',
            title: 'Netze',
            questionCount: 2,
            invalidCount: 1,
            types: { text: 1, multipleChoice: 1, matching: 0, identify: 0 },
            categories: [{ name: 'Routing', count: 2, types: { text: 1, multipleChoice: 1 } }],
            longDescription: '# Worum es geht',
        });
    });

    test('two decks with the same address are refused', async (t) => {
        const directory = await folder(t, { 'a b.json': '{}', 'a-b.json': '{}' });
        await assert.rejects(describeLibrary(directory), /Duplicate deck id "a-b"/);
    });
});

describe('the deck of a class', () => {
    const image = 'data:image/png;charset=utf-8;base64,AAAA';

    test('has a card for everyone, those without a photo as distractors', () => {
        const deck = rosterDeck({
            className: ' 10x ',
            students: [
                { firstName: 'Ada', lastName: 'Lovelace', image },
                { firstName: 'Alan', lastName: ' ', image: 'https://example.com/a.png' },
                { image },
                null,
            ],
        });
        assert.equal(deck.meta.name, '10x');
        assert.deepEqual(
            deck.cards.map(({ labels, media }) => [labels, media]),
            [
                [{ firstName: 'Ada', lastName: 'Lovelace' }, 'data:image/png;base64,AAAA'],
                [{ firstName: 'Alan' }, null],
            ]
        );
        const questions = parseDeckCards(deck).map(({ question }) => question);
        assert.deepEqual(questions, ['Ada Lovelace', 'Alan']);
    });
});
