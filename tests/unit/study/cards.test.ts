/** Asking and checking the types of cards. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type IdentifyCard, type IdentifySet, isIdentifyCard } from '../../../src/deck/card.ts';
import { parseDeckCards } from '../../../src/deck/parse-card.ts';
import {
    choicesFor,
    cueOf,
    namesOf,
    pickMode,
} from '../../../src/study/cards/identify/identify-modes.ts';
import { groupPairs, runsOf } from '../../../src/study/cards/matching/pair-groups.ts';
import { plainExplanation } from '../../../src/study/cards/plain-explanation.ts';
import {
    answersOf,
    isAnswer,
    markHits,
    normalizeAnswer,
} from '../../../src/study/cards/text/text-answer.ts';

const hits = (answer: string, written: string): string[] =>
    markHits(answer, written)
        .filter(({ isHit }) => isHit)
        .map(({ text }) => text);

describe('free text', () => {
    test('case, spaces and the full stop are no mistakes', () => {
        assert.equal(normalizeAnswer('  der   Bundestag '), 'der bundestag');
        assert.equal(normalizeAnswer('Was?!'), 'was');
        assert.ok(isAnswer('berlin', ['Berlin.']));
    });

    test('other answers can be right too, nothing written never is', () => {
        const answers = answersOf({ answer: 'a and b', accept: ['b and a', ' '] });
        assert.ok(isAnswer('B  and a', answers));
        assert.ok(!isAnswer('a and c', answers));
        assert.ok(!isAnswer('  ', answers));
    });

    test('the words that were written are marked in the answer', () => {
        const answer = 'Mind. 4 GB RAM, 64 GB Speicher und TPM 2.0.';
        const parts = markHits(answer, 'tpm 2.0, 4gb ram');
        assert.equal(parts.map(({ text }) => text).join(''), answer);
        assert.deepEqual(hits(answer, 'TPM 2.0, 4 GB RAM'), ['4 GB RAM', 'GB', 'TPM 2.0']);
    });

    test('a shared stem and another spelling of umlauts count', () => {
        assert.deepEqual(hits('Dynamic Host Configuration Protocol', 'dynamic host config'), [
            'Dynamic Host Configuration',
        ]);
        assert.deepEqual(hits('Der Schlüssel wird übertragen', 'Schluessel-Uebertragung'), [
            'Schlüssel',
            'übertragen',
        ]);
    });

    test('filler words, single letters and similar names do not', () => {
        const written = 'der die und ein a netzteil';
        assert.deepEqual(hits('Der Netzwerk-Switch und ein Router', written), []);
        assert.deepEqual(hits('Berlin', ''), []);
        assert.deepEqual(markHits('', 'x'), []);
    });
});

test('an explanation does not repeat the verdict the row already shows', () => {
    assert.equal(plainExplanation('Falsch: das ist Layer 2.'), 'Das ist Layer 2.');
    assert.equal(plainExplanation('Richtig – 48 Bit.'), '48 Bit.');
    assert.equal(plainExplanation('Falsch: print() zeigt es.'), 'print() zeigt es.');
    const other = 'Richtige Maske, falsches Netz.';
    assert.equal(plainExplanation(other), other);
});

describe('made pairs', () => {
    test('pairs that share a tile are one group and lie next to each other', () => {
        const groups = groupPairs([
            [0, 5],
            [1, 6],
            [0, 6],
            [2, 7],
        ]);
        assert.deepEqual(groups, [
            [
                [0, 5],
                [0, 6],
                [1, 6],
            ],
            [[2, 7]],
        ]);
    });

    test('a tile spans the rows that follow each other', () => {
        assert.deepEqual(runsOf([0, 0, 1, 0]), [
            { tile: 0, start: 0, length: 2 },
            { tile: 1, start: 2, length: 1 },
            { tile: 0, start: 3, length: 1 },
        ]);
        assert.deepEqual(runsOf([]), []);
    });
});

describe('picture cards', () => {
    const PEOPLE = [
        ['Ada', 'Lovelace', 'A'],
        ['Alan', 'Turing', 'A'],
        ['Grace', 'Hopper', 'B'],
        ['Konrad', 'Zuse', 'B'],
    ] as const;

    function roster(set: Partial<IdentifySet> = {}): readonly [IdentifyCard, IdentifyCard[]] {
        const [card, ...siblings] = parseDeckCards({
            set: { labelParts: ['first', 'last'], ...set },
            cards: PEOPLE.map(([first, last, category]) => ({
                type: 'identify',
                labels: { first, last },
                categories: [category],
                // Nobody has a picture of the last one.
                media: last === 'Zuse' ? null : `${first}.png`,
                ...(first === 'Ada' && { accept: ['Countess'] }),
            })),
        }).filter((other) => isIdentifyCard(other));
        assert.ok(card);
        return [card, siblings];
    }

    const modeAt = (step: number, set?: Partial<IdentifySet>): string =>
        pickMode(...roster(set), { step, repetitions: 0 });

    test('first to recognise, then to complete, then by heart', () => {
        assert.match(modeAt(0), /^pick/);
        assert.match(modeAt(1), /^pick/);
        assert.equal(modeAt(2), 'recallPart');
        assert.equal(modeAt(3), 'recall');
        // A single name has no part to give away.
        assert.equal(modeAt(2, { labelParts: ['first'] }), 'recall');
    });

    test('without enough others to choose from, the name is typed', () => {
        const [card] = roster();
        assert.equal(pickMode(card, [], { step: 0, repetitions: 0 }), 'recallPart');
        assert.equal(modeAt(0, { distractors: 3, modes: ['pickMedia', 'recall'] }), 'recallPart');
        assert.equal(modeAt(0, { distractors: 3, modes: ['pickLabel'] }), 'pickLabel');
    });

    test('wrong answers from the same category come first, pictures need one', () => {
        const [card, siblings] = roster({ distractors: 1 });
        for (let round = 0; round < 20; round++) {
            const names = choicesFor(card, siblings, 'pickLabel').map(({ question }) => question);
            assert.deepEqual(names.toSorted(), ['Ada Lovelace', 'Alan Turing']);
        }
        const [one, others] = roster({ distractors: 3 });
        const pictures = choicesFor(one, others, 'pickMedia').map(({ media }) => media);
        assert.deepEqual(new Set(pictures), new Set(['Ada.png', 'Alan.png', 'Grace.png']));
    });

    test('which names count is up to the deck; the part that was given does not', () => {
        const isRight = (name: string, accept: IdentifySet['accept']): boolean =>
            isAnswer(name, namesOf(roster({ accept })[0], 'recall'));
        assert.ok(isRight('ada', 'anyPart'));
        assert.ok(!isRight('Ada', 'full'));
        assert.ok(isRight('Ada Lovelace', 'full'));
        assert.ok(isRight('Lovelace Ada', 'allParts'));
        assert.ok(!isRight('Ada', 'allParts'));
        assert.ok(isRight('Countess', 'full'));

        const [card] = roster();
        assert.equal(cueOf(card), 'Lovelace');
        assert.ok(isAnswer('Ada', namesOf(card, 'recallPart')));
        assert.ok(isAnswer('Ada Lovelace', namesOf(card, 'recallPart')));
        assert.ok(!isAnswer('Lovelace', namesOf(card, 'recallPart')));
    });
});
