import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MatchingLayout } from '../../../server/src/protocol.ts';
import {
    answerPoints,
    competitionRanks,
    questionPoints,
    shareOfAnswer,
    type Solution,
} from '../../../src/quiz/scoring.ts';

const LAYOUT: MatchingLayout = { left: 3, pairs: 3, reuseLeft: false, reuseRight: false };

const choice = (...correct: number[]): Solution => ({ correct, matching: null });
const pairs = (...correct: number[]): Solution => ({ correct, matching: LAYOUT });

function assertClose(actual: number, expected: number): void {
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
}

describe('the share of an answer that is right', () => {
    test('multiple choice counts out of all that is right or chosen', () => {
        assertClose(shareOfAnswer(choice(0), [0]), 1);
        assertClose(shareOfAnswer(choice(0), [0, 1]), 1 / 2);
        assertClose(shareOfAnswer(choice(0), [0, 1, 2, 3]), 1 / 4);
        assertClose(shareOfAnswer(choice(0, 2), [2, 0]), 1);
        assertClose(shareOfAnswer(choice(0, 2), [0]), 1 / 2);
        assertClose(shareOfAnswer(choice(0, 2), [1, 3]), 0);
    });

    test('no answer and no solution are worth nothing', () => {
        assertClose(shareOfAnswer(choice(0), []), 0);
        assertClose(shareOfAnswer(choice(), [0]), 0);
        assertClose(shareOfAnswer(pairs(0, 3), []), 0);
    });

    test('matching counts the right pairs, linking everything does not pay off', () => {
        assertClose(shareOfAnswer(pairs(0, 3, 1, 4, 2, 5), [2, 5, 1, 4, 0, 3]), 1);
        assertClose(shareOfAnswer(pairs(0, 3, 1, 4, 2, 5), [0, 3]), 1 / 3);
        assertClose(shareOfAnswer(pairs(0, 2, 1, 3), [0, 2, 0, 3, 1, 2, 1, 3]), 1 / 2);
    });

    test('a pair that is sent twice counts once', () => {
        assertClose(shareOfAnswer(pairs(0, 3, 1, 4), [0, 3, 0, 3]), 1 / 2);
    });
});

describe('points', () => {
    test('they rise from the first to the last question', () => {
        assert.deepEqual(
            [0, 1, 2].map((index) => questionPoints(index, 3)),
            [100, 200, 300]
        );
        assert.equal(questionPoints(0, 1), 100);
    });

    test('speed brings up to half of them on top', () => {
        const answer = { share: 1, points: 100, seconds: 20 };
        assert.equal(answerPoints({ ...answer, secondsTaken: 0 }), 150);
        assert.equal(answerPoints({ ...answer, secondsTaken: 10 }), 125);
        assert.equal(answerPoints({ ...answer, secondsTaken: 20 }), 100);
        assert.equal(answerPoints({ ...answer, share: 0.5, secondsTaken: 10 }), 62.5);
    });

    test('a clock that is off neither costs points nor brings more', () => {
        const answer = { share: 1, points: 100, seconds: 20 };
        assert.equal(answerPoints({ ...answer, secondsTaken: -3 }), 150);
        assert.equal(answerPoints({ ...answer, secondsTaken: 99 }), 100);
        assert.equal(answerPoints({ ...answer, secondsTaken: null }), 100);
    });
});

test('places are shared by those with the same points on the screen', () => {
    assert.deepEqual(competitionRanks([300.2, 299.6, 120, 0, 0]), [1, 1, 3, 4, 4]);
    assert.deepEqual(competitionRanks([]), []);
});
