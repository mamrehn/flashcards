/** Choosing cards, and going through them. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Card } from '../../../src/deck/card.ts';
import type { SavedDecks } from '../../../src/deck/saved-decks.ts';
import { type DeckCard, keyOf, parseKey } from '../../../src/study/deck-card.ts';
import { groupByLevel, inPracticeOrder } from '../../../src/study/hub/manage/managed-cards.ts';
import { daysUntil } from '../../../src/study/hub/overview/exam.ts';
import { scopeOf, trendOf } from '../../../src/study/hub/overview/scope.ts';
import { findWeakSpots } from '../../../src/study/hub/overview/weak-spots.ts';
import { DeckSelection } from '../../../src/study/picker/deck-selection.ts';
import type { CardProgress } from '../../../src/study/progress/card-progress.ts';
import { knowledgeOfAll } from '../../../src/study/progress/knowledge.ts';
import { describeHistory, orderForReading } from '../../../src/study/reading/reading-order.ts';
import { orderRound } from '../../../src/study/round/round-order.ts';
import { describeRound } from '../../../src/study/round/round-words.ts';
import { Round } from '../../../src/study/round/round.ts';
import {
    categoriesIn,
    searchTopics,
    sortCategories,
    type Topic,
    topicsOf,
} from '../../../src/study/topics.ts';
import { cardCount, formatScore } from '../../../src/study/wording.ts';

const NOW = new Date(2026, 11, 24, 10);

const text = (question: string, ...categories: string[]): Card => ({
    question,
    answer: 'a',
    categories,
});
const choice = (question: string, ...categories: string[]): Card => ({
    question,
    options: ['a', 'b'],
    correct: [0],
    categories,
});
const inDeck = (question: string, deck = 'deck'): DeckCard => ({ deck, card: text(question) });
const questionsOf = (cards: readonly DeckCard[]): string[] =>
    cards.map(({ card }) => card.question);

/** Answered like this, and due in so many minutes. */
const known = (minutes: number, ...history: number[]): CardProgress => ({
    step: 1,
    repetitions: history.length,
    nextReview: new Date(NOW.getTime() + minutes * 60_000),
    history,
    confHistory: history.map(() => null),
});

const DECKS: SavedDecks = {
    'netze-1': {
        meta: { name: 'Netze', subject: 'IT', learningUnit: 'LF 3' },
        cards: [text('A?', 'Subnetting'), choice('B?', 'Subnetting', 'Routing')],
    },
    'netze-2': { meta: { name: 'Netze' }, cards: [text('C?', 'Routing'), text('D?')] },
    farben: { cards: [text('E?', 'Äpfel'), text('F?', 'Zitronen')] },
};

/** @param title - of a topic that exists */
function topic(title: string): Topic {
    const found = topicsOf(DECKS).find((other) => other.title === title);
    assert.ok(found);
    return found;
}

const find = (term: string): string[] =>
    searchTopics(topicsOf(DECKS), term).map(({ title }) => title);

describe('topics', () => {
    test('decks with the same name are one topic, the others stand for themselves', () => {
        assert.deepEqual(
            topicsOf(DECKS).map(({ title, subtitle, decks }) => [title, subtitle, decks]),
            [
                ['Netze', 'IT, LF 3', ['netze-1', 'netze-2']],
                ['farben', '', ['farben']],
            ]
        );
    });

    test('categories are sorted, the cards without one come last', () => {
        const names = sortCategories(categoriesIn(topic('Netze').cards)).map(({ name }) => name);
        assert.deepEqual(names, ['Routing', 'Subnetting', '__uncategorized__']);
    });

    test('are found by title, file and category', () => {
        assert.deepEqual(find('subnet'), ['Netze']);
        assert.deepEqual(find(' NETZE-2 '), ['Netze']);
        assert.deepEqual(find('äpfel'), ['farben']);
        assert.deepEqual(find(''), ['farben', 'Netze']);
        assert.deepEqual(find('xyz'), []);
    });
});

describe('the selection', () => {
    test('by category and type; a card in two categories needs one of them', () => {
        const netze = topic('Netze');
        const selection = new DeckSelection(null);
        assert.deepEqual(selection.cardsOf(netze), []);
        selection.setCategory(netze, 'Routing', true);
        assert.deepEqual(questionsOf(selection.cardsOf(netze)), ['B?', 'C?']);
        selection.toggleType(netze, 'Routing', 'text');
        assert.deepEqual(questionsOf(selection.cardsOf(netze)), ['B?']);

        // The next visit starts where this one ended.
        const later = new DeckSelection(selection.toJson());
        assert.deepEqual(questionsOf(later.cardsOf(netze)), ['B?']);
        later.selectOnly([topic('farben')]);
        assert.deepEqual(later.cardsOf(netze), []);
    });

    test('with a single type an old choice of types does not leave cards out', () => {
        const farben = topic('farben');
        const selection = new DeckSelection(null);
        selection.setTopic(farben, true);
        selection.toggleType(farben, 'Äpfel', 'text');
        assert.equal(selection.cardsOf(farben).length, 2);
    });
});

const answered = (score: number) => ({ score, confidence: 3, isSelfRated: false }) as const;

const countOf = (sitting: number) =>
    ({ levels: [0, 0, 3 - sitting, sitting], fresh: 0, total: 3 }) as const;

describe('a round', () => {
    const cards = ['A?', 'B?', 'C?'].map((question) => inDeck(question));
    const start = (): Round => new Round({ kind: 'decks', decks: ['deck'], cards }, cards);

    test('starts with what is due, the weakest first, then what is new', () => {
        const progress = new Map([
            ['A?', known(60, 1)],
            ['B?', known(-5, 1)],
            ['C?', known(-5, 0)],
        ]);
        const order = orderRound(
            [...cards, inDeck('D?')],
            ({ card }) => progress.get(card.question),
            NOW
        );
        assert.deepEqual(questionsOf(order.cards), ['C?', 'B?', 'D?', 'A?']);
        assert.equal(order.note, 'Zuerst 2 Karten zum Wiederholen und eine neue, dann der Rest.');
        assert.equal(orderRound(cards, () => undefined, NOW).note, '');
    });

    test('undo goes back to the card and forgets its answer', () => {
        const round = start();
        assert.equal(round.undo(), undefined);
        round.answer(answered(1), undefined);
        assert.ok(round.isAnswered);
        round.next();
        assert.ok(!round.isAnswered);
        assert.equal(round.undo()?.card.card.question, 'A?');
        assert.equal(round.position, 0);
        assert.equal(round.toSession(NOW), null);
    });

    test('becomes a line in the journal', () => {
        const round = start();
        for (const score of [1, 0.55]) {
            round.answer(answered(score), undefined);
            round.next();
        }
        assert.deepEqual(round.toSession(NOW), {
            endedAt: NOW.toISOString(),
            deckNames: ['deck'],
            cardsAnswered: 2,
            correct: 1.6,
            avgScore: 78,
            avgConfidence: 3,
        });
        assert.deepEqual(round.deckResults, [{ deck: 'deck', share: 78 }]);
    });

    test('is summed up by what sits now', () => {
        assert.equal(
            describeRound(countOf(0), 0),
            '3 Karten geübt. Was wackelt, kommt beim nächsten Mal zuerst.'
        );
        assert.equal(
            describeRound(countOf(2), 1),
            '2 von 3 Karten sitzen, 1 mehr als vor der Runde. ' +
                'Was wackelt, kommt beim nächsten Mal zuerst.'
        );
        assert.equal(describeRound(countOf(3), 0), 'Alle 3 Karten sitzen.');
    });
});

const managed = (question: string, progress: CardProgress, isGone = false) => ({
    key: question,
    question,
    progress,
    deckCard: isGone ? undefined : inDeck(question),
});

const snapshot = (day: string, perDeck: Record<string, number>) => ({
    date: day,
    overallPercent: 10,
    attempted: 1,
    total: 1,
    masteredCount: 0,
    calibration: null,
    perDeck,
});

describe('the progress view', () => {
    test('groups the cards by level and practises the weakest first', () => {
        const groups = groupByLevel([
            managed('fast', known(1, 1)),
            managed('üben spät', known(9, 0)),
            managed('weg', known(0, 0), true),
            managed('üben früh', known(3, 0)),
        ]);
        assert.deepEqual(
            groups.map(({ level, cards }) => [level, cards.length]),
            [
                [0, 3],
                [2, 1],
            ]
        );
        assert.deepEqual(questionsOf(inPracticeOrder(groups)), ['üben früh', 'üben spät', 'fast']);
    });

    test('finds the weakest topics among those that were practised', () => {
        const progress = new Map([
            ['A?', known(0, 0)],
            ['B?', known(0, 1)],
        ]);
        const { spots, worst, action } = findWeakSpots(topicsOf(DECKS), (cards) =>
            knowledgeOfAll(cards.map(({ card }) => progress.get(card.question)))
        );
        assert.deepEqual(
            spots.map(({ label, percent }) => [label, percent]),
            [
                ['Routing', 39],
                ['Subnetting', 42],
            ]
        );
        assert.equal(worst.length, 2);
        assert.equal(action, 'Diese Karten üben');
    });

    test('the curve of a topic is the average of its decks', () => {
        const snapshots = [
            snapshot('2026-12-01', { farben: 5 }),
            snapshot('2026-12-02', { 'netze-1': 30, 'netze-2': 41, farben: 5 }),
        ];
        const trend = (title: string | null) =>
            trendOf(snapshots, scopeOf(topicsOf(DECKS), title)).map(({ percent }) => percent);
        assert.deepEqual(trend('Netze'), [36]);
        assert.deepEqual(trend(null), [10, 10]);
        assert.deepEqual(trend('gelöscht'), [10, 10]);
    });

    test('counts the days in the calendar until the exam', () => {
        assert.equal(daysUntil('2026-12-24', new Date(2026, 11, 24, 23, 50)), 0);
        assert.equal(daysUntil('2026-12-25', new Date(2026, 11, 24, 0, 5)), 1);
        assert.equal(daysUntil('2026-12-23', NOW), -1);
        // Across the change to summer time.
        assert.equal(daysUntil('2027-04-01', new Date(2027, 2, 20)), 12);
    });
});

test('the reading view shows what went badly first, what is new last', () => {
    const progress = new Map([
        ['A?', known(0, 1)],
        ['B?', known(0, 0, 0.5)],
    ]);
    const { answered, fresh } = orderForReading(
        ['A?', 'B?', 'C?'].map((question) => inDeck(question)),
        ({ card }) => progress.get(card.question)
    );
    assert.deepEqual(questionsOf(answered.map(({ deckCard }) => deckCard)), ['B?', 'A?']);
    assert.deepEqual(questionsOf(fresh.map(({ deckCard }) => deckCard)), ['C?']);
});

test('how a card went so far, in words', () => {
    assert.equal(describeHistory([1, 0, 1]), '2 von 3 Mal richtig beantwortet');
    assert.equal(describeHistory([0.5]), '1 Versuch: 50 % richtig');
    assert.equal(
        describeHistory([0, 0.25, 0.5, 0.5, 1, 1]),
        'Letzte Versuche: … → 25 % → 50 % → 50 % → 100 % → 100 %'
    );
});

test('the key of a card is its deck and its question', () => {
    const card = inDeck('Was ist a|||b?', 'netze');
    assert.deepEqual(parseKey(keyOf(card)), { deck: 'netze', question: 'Was ist a|||b?' });
    assert.equal(parseKey('kein Schlüssel'), undefined);
});

test('numbers in German', () => {
    assert.equal(cardCount(1), '1 Karte');
    assert.equal(cardCount(0), '0 Karten');
    assert.equal(formatScore(7.5), '7,5');
    assert.equal(formatScore(8), '8');
});
