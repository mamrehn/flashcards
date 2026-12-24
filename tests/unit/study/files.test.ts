/** Files that come in: decks and backups. Files that go out: CSV and Anki. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Card } from '../../../src/deck/card.ts';
import { parseDeckCards } from '../../../src/deck/parse-card.ts';
import { isBackup, parseBackup } from '../../../src/study/files/backup.ts';
import { describeSkipped, findDecks } from '../../../src/study/files/found-decks.ts';
import {
    localDay,
    parseAchievements,
    parseSessions,
    parseSnapshots,
} from '../../../src/study/progress/journal-entries.ts';
import { toAnki } from '../../../src/study/reading/anki.ts';
import { toCsv } from '../../../src/study/reading/csv.ts';

describe('decks in a file', () => {
    const card = { question: 'Q', answer: 'A' };

    test('those of an archive share its name, unless they have their own', () => {
        const { decks, failed } = findDecks(
            [
                { name: 'manifest.json', content: { meta: { name: 'Archiv' } } },
                { name: 'eins.json', content: { cards: [card] } },
                { name: 'zwei.json', content: { meta: { name: 'Eigener' }, cards: [card, card] } },
                { name: 'leer.json', content: { cards: [] } },
            ],
            { name: 'Bibliothek' }
        );
        assert.deepEqual(
            decks.map(({ name, deck }) => [name, deck.meta?.name]),
            [
                ['eins', 'Archiv'],
                ['zwei', 'Eigener'],
            ]
        );
        assert.equal(failed, 1);
        assert.equal(describeSkipped(decks), '1 Karte ausgelassen (unvollständig oder doppelt).');
    });

    test('a deck without a name takes that of the library', () => {
        const files = [{ name: 'eins.json', content: { cards: [card] } }];
        const { decks } = findDecks(files, { name: 'Bibliothek' });
        assert.equal(decks[0]?.deck.meta?.name, 'Bibliothek');
        assert.equal(describeSkipped(decks), '');
    });
});

describe('a backup', () => {
    test('is told from a deck', () => {
        assert.ok(isBackup({ flashcardDecks: {} }));
        assert.ok(!isBackup({ cards: [] }));
        assert.ok(!isBackup(null));
    });

    test('only what is well-formed gets in, nothing hostile', () => {
        const backup = parseBackup({
            flashcardDecks: {
                gut: { cards: [{ question: 'Q', answer: 'A' }], meta: { name: 'Thema' } },
                kaputt: { cards: 'nein' },
                leer: { cards: [{ foo: 1 }] },
            },
            spacedRepetitionData: {
                'gut|||Q': { step: 2, history: [1, 'x', 0.5], nextReview: '2026-01-01T00:00:00Z' },
                ohneFrage: { step: 1 },
            },
            lernstandHistory: [
                { date: '2026-09-01', overallPercent: 40, perDeck: { gut: 40, x: '<b>' } },
                { date: '2026-<img src=x onerror=alert(1)>', overallPercent: 50 },
            ],
            sessionHistory: [
                { endedAt: '2026-09-01T10:00:00Z', cardsAnswered: '<img src=x>', avgScore: 180 },
                { endedAt: 'irgendwann' },
            ],
            achievements: { deckMastered: { gut: '2026-09-01', x: 5 }, bestSessionScore: 'x' },
            examDate: '"><script>',
        });
        assert.deepEqual(Object.keys(backup.decks), ['gut']);
        assert.equal(backup.droppedDecks, 2);
        assert.equal(backup.examDate, null);
        assert.deepEqual(
            backup.snapshots?.map(({ perDeck }) => perDeck),
            [{ gut: 40 }]
        );
        assert.deepEqual(
            backup.sessions?.map(({ cardsAnswered, avgScore }) => [cardsAnswered, avgScore]),
            [[0, 100]]
        );
        assert.deepEqual(backup.achievements, {
            deckMastered: { gut: '2026-09-01' },
            bestSessionScore: 0,
        });
    });

    test('what is not in the file stays as it is on the device', () => {
        const { progress, snapshots, sessions, achievements } = parseBackup({ flashcardDecks: {} });
        assert.deepEqual([progress, snapshots, sessions, achievements], [null, null, null, null]);
    });

    test('journals that are none are empty', () => {
        assert.deepEqual(parseSnapshots({ oops: true }), []);
        assert.deepEqual(parseSessions('x'), []);
        assert.deepEqual(parseAchievements(null), { deckMastered: {}, bestSessionScore: 0 });
    });

    test('the day is the one on the wall, also shortly after midnight', () => {
        assert.equal(localDay(new Date(2026, 0, 5, 0, 10)), '2026-01-05');
        assert.equal(localDay(new Date(2026, 11, 31, 23, 50)), '2026-12-31');
    });
});

const MATCHING: Card = {
    question: 'Ordne zu.',
    pairs: [
        { left: 'Deutschland', right: 'Berlin' },
        { left: null, right: 'Paris' },
    ],
    categories: ['Geo Grafie'],
};
const CHOICE: Card = {
    question: 'Welche?',
    options: ['```\na = 1\nprint(a)\n```', 'Mit `push`'],
    correct: [0],
    explanations: { 1: '`push` gibt es nicht.' },
    explanation: 'Weil.',
};

/** The cells of one card, without the quotes. */
const rowOf = (card: Card): string[] => {
    const [, row = ''] = toCsv([{ card, deck: 'deck' }]).split('\r\n', 2);
    return row.slice(1, -1).split('";"');
};

describe('the table for Excel', () => {
    test('every type of card has its answer', () => {
        assert.deepEqual(rowOf(MATCHING), [
            'Ordne zu.',
            'Deutschland → Berlin; (passt zu keinem) Paris',
            '',
            '',
            '',
            'Geo Grafie',
            'deck',
        ]);
        assert.deepEqual(rowOf(CHOICE).slice(1, 5), [
            '',
            'Mit push: push gibt es nicht.; Weil.',
            'a = 1\nprint(a); Mit push',
            'a = 1\nprint(a)',
        ]);
        const [person] = parseDeckCards({
            set: { labelParts: ['first', 'last'] },
            cards: [
                { type: 'identify', labels: { first: 'Ada', last: 'Lovelace' }, media: 'a.png' },
            ],
        });
        assert.ok(person);
        assert.equal(rowOf(person)[1], 'Ada Lovelace');
    });

    test('quotes are doubled, and no text becomes a formula', () => {
        const answers = ['Er sagt "ja"; dann', '= weist zu', '-5'].map((answer) =>
            toCsv([{ card: { question: 'Q', answer }, deck: 'd' }])
        );
        assert.ok(answers[0]?.includes('"Er sagt ""ja""; dann"'));
        assert.ok(answers[1]?.includes('"\'= weist zu"'));
        assert.ok(answers[2]?.includes('"-5"'));
    });
});

const fieldsOf = (card: Card): string[] =>
    toAnki([{ card, deck: 'mein deck' }])
        .split('\n')
        .at(-1)
        ?.split('\t') ?? [];

describe('the file for Anki', () => {
    test('is HTML, so the texts are escaped', () => {
        assert.deepEqual(
            fieldsOf({
                question: 'Ist 3 < 5?',
                answer: 'Ja, <b> bleibt\tText',
                explanation: 'Zeile 1\nZeile 2',
                categories: ['Mathe Basics'],
            }),
            [
                'Ist 3 &lt; 5?',
                'Ja, &lt;b&gt; bleibt Text',
                'Zeile 1<br>Zeile 2',
                'Mathe_Basics deck::mein_deck',
            ]
        );
    });

    test('options stand on the front, the right ones on the back', () => {
        const [front, back, extra] = fieldsOf(CHOICE);
        assert.equal(
            front,
            'Welche?<br><br>A) <pre>a = 1<br>print(a)</pre><br>B) Mit <code>push</code>'
        );
        assert.equal(back, 'A) <pre>a = 1<br>print(a)</pre>');
        assert.equal(extra, 'B: <code>push</code> gibt es nicht.<br>Weil.');
    });
});
