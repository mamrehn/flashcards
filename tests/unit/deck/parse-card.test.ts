/** Deck files are written by hand: what gets in, and as what. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Card, cardCode, cardType, isPoolOnly } from '../../../src/deck/card.ts';
import {
    isSafeMediaSource,
    parseDeckCards,
    parseStoredCards,
} from '../../../src/deck/parse-card.ts';
import { parseSavedDecks } from '../../../src/deck/saved-decks.ts';

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

const questionsOf = (cards: readonly Card[]): string[] => cards.map(({ question }) => question);

const typeOf = (raw: object): string | undefined => {
    const [card] = parseDeckCards({ cards: [{ question: 'Q', ...raw }] });
    return card && cardType(card);
};

describe('the cards of a deck file', () => {
    test('a broken card is left out and does not cost the rest', () => {
        const cards = parseDeckCards({
            cards: [
                null,
                'text',
                { question: 'A?', answer: 'a' },
                { question: 'Keine Antwort' },
                { question: { de: 'B?' }, answer: 'b' },
                { question: 'C?', options: ['x', null], correct: [0] },
                { question: 'D?', options: ['x'], correct: [5] },
                { question: 'E?', pairs: [{ left: 'a', right: 'b' }] },
            ],
        });
        assert.deepEqual(questionsOf(cards), ['A?']);
    });

    test('of two cards with the same question the last one counts, in the first place', () => {
        const cards = parseDeckCards({
            cards: [
                { question: 'A?', answer: 'alt' },
                { question: 'B?', answer: 'b' },
                { question: 'A?', answer: 'neu' },
            ],
        });
        assert.deepEqual(cards, [
            { question: 'A?', answer: 'neu' },
            { question: 'B?', answer: 'b' },
        ]);
    });

    test('numbers become text, a single category a list', () => {
        const cards = parseDeckCards({
            cards: [
                { question: 'Wie viele?', answer: 0, categories: [2024, ' ', 'Zahlen'] },
                { question: '2 + 2?', options: [3, 4], correct: [1, 1], categories: 'Rechnen' },
                { question: 'Ordne zu', pairs: [{ left: 1, right: 2 }, { right: 'x' }] },
            ],
        });
        assert.deepEqual(cards, [
            { question: 'Wie viele?', answer: '0', categories: ['2024', 'Zahlen'] },
            { question: '2 + 2?', options: ['3', '4'], correct: [1], categories: ['Rechnen'] },
            {
                question: 'Ordne zu',
                pairs: [
                    { left: '1', right: '2' },
                    { left: null, right: 'x' },
                ],
            },
        ]);
    });

    test('the type decides, else the shape does', () => {
        const pairs = [
            { left: 'a', right: 'b' },
            { left: 'c', right: 'd' },
        ];
        assert.equal(typeOf({ answer: 'a' }), 'text');
        assert.equal(typeOf({ options: ['a'], correct: [0] }), 'mc');
        assert.equal(typeOf({ pairs }), 'matching');
        assert.equal(typeOf({ labels: { name: 'X' }, media: PICTURE }), 'identify');
        assert.equal(typeOf({ type: 'IDENTIFY', labels: { name: 'X' } }), 'identify');
        assert.equal(typeOf({ type: 'mc', pairs, options: ['a'], correct: [0] }), 'mc');
    });

    test('code keeps its indentation, blank lines at the end go', () => {
        const [first, second] = parseDeckCards({
            cards: [
                { question: 'A?', answer: 'a', code: 'if x:\n    print(x)\n\n' },
                { question: 'B?', answer: 'b', code: 42 },
            ],
        });
        assert.ok(first && second);
        assert.equal(cardCode(first), 'if x:\n    print(x)');
        assert.equal(cardCode(second), '');
    });
});

describe('cards with a picture', () => {
    const SET = { labelParts: ['firstName', 'lastName'], prompt: 'Wer?' };
    const parse = (...cards: object[]): Card[] =>
        parseDeckCards({ set: SET, cards: cards.map((card) => ({ type: 'identify', ...card })) });

    test('take over the settings of their set, and their name is the question', () => {
        const [card] = parse({
            media: PICTURE,
            labels: { firstName: 'Ada', lastName: 'Lovelace' },
        });
        assert.equal(card?.question, 'Ada Lovelace');
        assert.ok('identify' in card);
        assert.equal(card.identify.prompt, 'Wer?');
        assert.equal(card.identify.accept, 'anyPart');
    });

    test('without a picture they only serve as distractors', () => {
        const cards = parse(
            { labels: { firstName: 'Konrad', lastName: 'Zuse' } },
            { labels: { firstName: 'Ada' }, media: PICTURE }
        );
        assert.deepEqual(
            cards.map((card) => isPoolOnly(card)),
            [true, false]
        );
    });

    test('need a name, and a picture that may be loaded', () => {
        assert.deepEqual(parse({ labels: { firstName: ' ' }, media: PICTURE }), []);
        assert.deepEqual(parse({ labels: { firstName: 'Ada' }, media: 'javascript:1' }), []);
    });

    test('allowed is what the CSP loads: inline images and those of the app', () => {
        for (const source of [
            PICTURE,
            'data:image/svg+xml;base64,AAAA',
            'decks/media/berlin.webp',
            'decks/media/Mona%20Lisa.JPG',
        ]) {
            assert.ok(isSafeMediaSource(source), source);
        }
        for (const source of [
            'https://example.com/a.png',
            '//example.com/a.png',
            '/etc/a.png',
            'decks/../../other-app/a.png',
            'decks/media/notes.txt',
            'data:text/html;base64,AAAA',
            '',
        ]) {
            assert.ok(!isSafeMediaSource(source), source);
        }
    });
});

describe('decks on this device', () => {
    test('those of an older version are tidied up, broken ones are dropped', () => {
        const cards = [{ question: 'Q', answer: 'A', categories: [7] }, null];
        assert.deepEqual(
            parseSavedDecks({ alt: { cards, meta: { name: 'Alt' } }, kaputt: { cards: 3 } }),
            {
                alt: {
                    cards: [{ question: 'Q', answer: 'A', categories: ['7'] }],
                    meta: { name: 'Alt' },
                },
            }
        );
        assert.deepEqual(parseSavedDecks(null), {});
    });

    test('a card with a picture from another site stays, as a name that is not asked', () => {
        const [card] = parseStoredCards([
            { type: 'identify', labels: { name: 'Ada' }, media: 'https://example.com/a.png' },
        ]);
        assert.ok(card && isPoolOnly(card));
    });
});
