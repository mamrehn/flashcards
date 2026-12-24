/** From the cards of a deck to the questions of a game. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MatchingCard } from '../../../src/deck/card.ts';
import { questionMessage, toLiveQuestion } from '../../../src/quiz/host/live-question.ts';
import { type QuizCard, readQuizCards } from '../../../src/quiz/host/quiz-card.ts';
import { questionTimes } from '../../../src/quiz/host/setup/question-times.ts';
import { TopicFilter } from '../../../src/quiz/host/setup/topic-filter.ts';

const choice = (question: string, ...categories: string[]): QuizCard => ({
    question,
    options: ['a', 'b', 'c'],
    correct: [1],
    categories,
});

const MATCHING: MatchingCard = {
    question: 'Was ist was?',
    pairs: [
        { left: 'Hund', right: 'Säugetier' },
        { left: 'Katze', right: 'Säugetier' },
        { left: 'Amsel', right: 'Vogel' },
        { left: null, right: 'Fisch' },
    ],
};

const questionsOf = (cards: readonly QuizCard[]): string[] => cards.map(({ question }) => question);

describe('cards that can be played live', () => {
    test('are found in every form of a deck file', () => {
        const card = { question: 'A?', options: ['1', '2'], correct: [0] };
        for (const file of [[card], { cards: [card] }, { questions: [card] }]) {
            assert.deepEqual(questionsOf(readQuizCards(file).cards), ['A?']);
        }
        assert.deepEqual(readQuizCards(null), { cards: [], skipped: 0 });
    });

    test('free text and matching with too many pairs are skipped and counted', () => {
        const pairs = Array.from({ length: 11 }, (_, index) => ({
            left: `l${index}`,
            right: `r${index}`,
        }));
        const { cards, skipped } = readQuizCards({
            cards: [
                { question: 'Text?', answer: 'x' },
                { question: 'Zu viele?', pairs },
                { question: 'Passt?', pairs: pairs.slice(1) },
            ],
        });
        assert.deepEqual(questionsOf(cards), ['Passt?']);
        assert.equal(skipped, 2);
    });
});

describe('the topic filter', () => {
    const cards = [choice('A?', 'Netze'), choice('B?', 'Netze', 'Python'), choice('C?')];

    test('a question is played when one of its topics is selected', () => {
        const filter = new TopicFilter();
        filter.update(cards);
        assert.deepEqual(
            filter.choices.map(({ topic, count }) => [topic, count]),
            [
                ['Netze', 2],
                ['Python', 1],
                [null, 1],
            ]
        );
        filter.toggle('Netze');
        assert.deepEqual(questionsOf(filter.apply(cards)), ['B?', 'C?']);
        assert.deepEqual(filter.names, ['Python']);
        filter.toggleAll();
        assert.equal(filter.isAllSelected, true);
        filter.toggleAll();
        assert.deepEqual(filter.apply(cards), []);
    });

    test('a change of the questions keeps what the teacher has chosen', () => {
        const filter = new TopicFilter();
        filter.update(cards);
        filter.toggle('Netze');
        filter.update([...cards, choice('D?', 'SQL')]);
        assert.deepEqual(filter.names, ['Python', 'SQL']);
    });

    test('the last topic left is played, even if it was switched off before', () => {
        const filter = new TopicFilter();
        const [first = choice('A?', 'Netze')] = cards;
        filter.update([first, choice('D?', 'SQL')]);
        filter.toggle('Netze');
        filter.update([first]);
        assert.deepEqual(questionsOf(filter.apply([first])), ['A?']);
    });
});

describe('the time for a question', () => {
    test('grows with what there is to read, between the limits', () => {
        const cards = [choice('kurz'), choice('x'.repeat(54)), choice('y'.repeat(104))];
        assert.deepEqual(questionTimes(cards, { min: 10, max: 30 }), [10, 20, 30]);
    });

    test('is in the middle when all questions are the same length', () => {
        const cards = [choice('eins'), choice('zwei')];
        assert.deepEqual(questionTimes(cards, { min: 10, max: 30 }), [20, 20]);
    });
});

describe('a card, laid out for its round', () => {
    test('the options are shuffled, the solution moves along', () => {
        for (let round = 0; round < 20; round++) {
            const { options, correct } = toLiveQuestion(choice('A?'), 20);
            assert.deepEqual(options.toSorted(), ['a', 'b', 'c']);
            assert.deepEqual(
                correct.map((index) => options[index]),
                ['b']
            );
        }
    });

    test('matching: terms first and in order, then every assignment once', () => {
        const { options, correct, matching } = toLiveQuestion(MATCHING, 20);
        assert.deepEqual(options.slice(0, 3), ['Hund', 'Katze', 'Amsel']);
        assert.deepEqual(options.slice(3).toSorted(), ['Fisch', 'Säugetier', 'Vogel']);
        assert.deepEqual(matching, { left: 3, pairs: 3, reuseLeft: false, reuseRight: true });
        assert.deepEqual(
            correct.map((index) => options[index]),
            ['Hund', 'Säugetier', 'Katze', 'Säugetier', 'Amsel', 'Vogel']
        );
    });

    test('the phones get no solution', () => {
        const round = { index: 0, total: 3, doublePoints: false };
        const message = questionMessage(toLiveQuestion(MATCHING, 20), round);
        assert.equal('correct' in message, false);
        assert.deepEqual(message.matching, {
            left: 3,
            pairs: 3,
            reuseLeft: false,
            reuseRight: true,
        });
    });
});
