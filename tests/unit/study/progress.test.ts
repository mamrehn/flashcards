/** What the study app knows about each card, and what follows from it. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IdentifyCard } from '../../../src/deck/card.ts';
import { calibrationOf, describeEstimates } from '../../../src/study/progress/calibration.ts';
import {
    afterAnswer,
    type CardProgress,
    type Confidence,
    knowledgeOf,
    levelOf,
    parseCardProgress,
    scheduleAfter,
} from '../../../src/study/progress/card-progress.ts';
import { filedUnder } from '../../../src/study/progress/filing.ts';
import { countLevels, goalFor, knowledgeOfAll } from '../../../src/study/progress/knowledge.ts';
import { findMilestones } from '../../../src/study/progress/milestones.ts';
import { rewordedQuestions } from '../../../src/study/progress/reworded.ts';

const NOW = new Date('2026-12-24T10:00:00Z');

/** Progress after these scores, each checked by the app. */
function practised(...scores: number[]): CardProgress | undefined {
    let progress: CardProgress | undefined;
    for (const score of scores) {
        progress = afterAnswer(progress, { score, confidence: null, isSelfRated: false }, NOW);
    }
    return progress;
}

/** Someone to recognise by their picture. */
const personCard = (name: string, media: string): IdentifyCard => ({
    type: 'identify',
    question: name,
    labels: { name },
    media,
    identify: {
        prompt: 'Wer?',
        labelParts: ['name'],
        accept: 'anyPart',
        modes: ['recall'],
        distractors: 2,
        mediaKind: 'image',
    },
});

describe('when a card comes back', () => {
    test('later after a right answer, much later when it is confirmed', () => {
        assert.deepEqual(scheduleAfter(0, 1, false), { step: 1, waitMinutes: 30 });
        assert.deepEqual(scheduleAfter(0, 1, true), { step: 2, waitMinutes: 120 });
        assert.deepEqual(scheduleAfter(1, 0.8, true), { step: 2, waitMinutes: 120 });
        assert.equal(scheduleAfter(6, 1, true).step, 6);
    });

    test('sooner after a partly right one, at once after a wrong one', () => {
        assert.deepEqual(scheduleAfter(3, 0.6, false), { step: 3, waitMinutes: 240 });
        assert.deepEqual(scheduleAfter(5, 0.2, false), { step: 0, waitMinutes: 10 });
    });
});

const rated = (score: number): CardProgress =>
    afterAnswer(undefined, { score, confidence: null, isSelfRated: true }, NOW);

describe('how well a card sits', () => {
    test('the four buttons lead to the four levels', () => {
        assert.deepEqual(
            [0, 0.6, 0.85, 1].map((score) => levelOf(rated(score))),
            [0, 1, 2, 3]
        );
    });

    test('a single right tick may be a guess, the second one confirms it', () => {
        assert.equal(levelOf(practised(1)), 2);
        assert.equal(levelOf(practised(1, 1)), 3);
        assert.equal(levelOf(practised(0, 1)), 2);
        assert.equal(levelOf(practised(1, 1, 0)), 0);
        assert.equal(levelOf(practised()), null);
    });

    test('the last answer counts most', () => {
        assert.equal(knowledgeOf(undefined), 0);
        assert.ok(knowledgeOf(practised(0, 1)) > knowledgeOf(practised(1, 0)));
        assert.equal(knowledgeOf(practised(1, 1, 1)), 1);
    });

    test('a card filed by hand lands on the level that was picked', () => {
        for (const progress of [practised(0, 0, 0), practised(1, 1, 1)]) {
            assert.ok(progress);
            for (const level of [0, 1, 2, 3] as const) {
                const moved = filedUnder(progress, level, NOW);
                assert.equal(levelOf(moved), level);
                assert.equal(moved.confHistory.length, moved.history.length);
            }
        }
    });
});

const stepOf = (interval: number): number | undefined => parseCardProgress({ interval })?.step;

describe('progress from storage or a backup', () => {
    test('only what is well-formed gets in', () => {
        assert.equal(parseCardProgress('x'), null);
        assert.deepEqual(
            parseCardProgress({
                step: 2,
                repetitions: '<img>',
                history: [1, 'x', 0.5, 7],
                confHistory: [3, 9],
                nextReview: 'morgen',
            }),
            {
                step: 2,
                repetitions: 0,
                history: [1, 0.5],
                confHistory: [3, null],
                // Unreadable means: ask again now, not never.
                nextReview: new Date(0),
            }
        );
    });

    test('older versions counted in days', () => {
        assert.deepEqual(
            [1, 3, 20].map((days) => stepOf(days)),
            [4, 5, 6]
        );
    });

    test('answers from before the app asked how sure they were have no estimate', () => {
        const old = parseCardProgress({ step: 1, history: [1, 0] }) ?? undefined;
        const now = afterAnswer(old, { score: 1, confidence: 3, isSelfRated: false }, NOW);
        assert.deepEqual(now.confHistory, [null, null, 3]);
    });
});

describe('a whole deck', () => {
    test('cards that were never practised count as 0', () => {
        const list = [practised(1, 1, 1), practised(0), undefined, undefined];
        assert.deepEqual(knowledgeOfAll(list), { percent: 25, attempted: 2, total: 4 });
        assert.deepEqual(countLevels(list), { levels: [1, 0, 0, 1], fresh: 2, total: 4 });
        assert.deepEqual(knowledgeOfAll([]), { percent: 0, attempted: 0, total: 0 });
    });

    test('to know a class means to know everyone', () => {
        const person = personCard('Ada', 'ada.png');
        const text = { question: 'Q', answer: 'A' };
        assert.equal(goalFor([{ deck: 'a', card: person }]), 95);
        assert.equal(
            goalFor([
                { deck: 'a', card: person },
                { deck: 'b', card: text },
            ]),
            85
        );
        assert.equal(goalFor([]), 85);
    });

    test('an update finds reworded questions again, if there is no doubt', () => {
        const options = ['ja', 'nein'];
        const before = [
            { question: 'Nennen Sie zwei Farben.', answer: 'Rot, Blau' },
            { question: 'Bleibt', answer: '1' },
            { question: 'Ja oder nein A?', options, correct: [0] },
            { question: 'Ja oder nein B?', options, correct: [0] },
            { question: 'Fällt weg', answer: 'x' },
        ];
        const after = [
            { question: 'Nenne zwei Farben.', answer: 'Rot, Blau' },
            { question: 'Bleibt', answer: '1' },
            { question: 'Ja oder nein C?', options, correct: [0] },
            { question: 'Ganz neu', answer: 'y' },
        ];
        assert.deepEqual(rewordedQuestions(before, after), [
            ['Nennen Sie zwei Farben.', 'Nenne zwei Farben.'],
        ]);
    });

    test('a corrected name keeps its progress, a new person starts anew', () => {
        const ada = personCard('Ada', 'ada.png');
        assert.deepEqual(rewordedQuestions([ada], [personCard('Ada L.', 'ada.png')]), [
            ['Ada', 'Ada L.'],
        ]);
        assert.deepEqual(rewordedQuestions([ada], [personCard('Grace', 'grace.png')]), []);
    });
});

const answers = (...pairs: [Confidence | null, number][]): CardProgress => ({
    step: 0,
    repetitions: pairs.length,
    nextReview: NOW,
    history: pairs.map(([, score]) => score),
    confHistory: pairs.map(([confidence]) => confidence),
});

describe('how sure someone was', () => {
    test('is compared with how it went', () => {
        const { percent, count, byConfidence } = calibrationOf([
            answers([3, 1], [3, 0], [null, 1]),
            answers([1, 0]),
        ]);
        assert.equal(percent, 67);
        assert.equal(count, 3);
        assert.deepEqual(
            byConfidence.map(({ accuracy }) => accuracy),
            [0, null, 50]
        );
        assert.equal(calibrationOf([]).percent, null);
    });

    test('is summed up in words', () => {
        assert.equal(describeEstimates([]), '');
        assert.equal(
            describeEstimates([
                { confidence: 3, score: 1 },
                { confidence: 3, score: 0 },
            ]),
            'Bei „Sicher“ lagst du 1 von 2 Mal richtig. „Sicher“ war öfter eine Überraschung: ' +
                'Schau dir diese Karten noch einmal an.'
        );
        assert.equal(
            describeEstimates([{ confidence: 1, score: 1 }]),
            'Du bist strenger zu dir als nötig.'
        );
    });
});

test('milestones: a deck is mastered once, a best round has to beat another one', () => {
    const decks = [
        { name: 'alt', percent: 100, goal: 85, total: 3 },
        { name: 'neu', percent: 85, goal: 85, total: 3 },
        { name: 'fast', percent: 84, goal: 85, total: 3 },
        { name: 'leer', percent: 100, goal: 85, total: 0 },
    ];
    const before = { deckMastered: { alt: '2026-01-01' }, bestSessionScore: 0 };
    const first = findMilestones(before, decks, 60, NOW);
    assert.deepEqual(first.mastered, ['neu']);
    assert.equal(first.isBestRound, false);
    assert.deepEqual(Object.keys(first.achievements.deckMastered), ['alt', 'neu']);

    const second = findMilestones(first.achievements, decks, 80, NOW);
    assert.deepEqual(second.mastered, []);
    assert.equal(second.isBestRound, true);
    assert.equal(second.achievements.bestSessionScore, 80);
});
