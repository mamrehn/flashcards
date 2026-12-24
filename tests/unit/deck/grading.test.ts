/** How much of an answer is right. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareChoice, comparePairs, shareOf } from '../../../src/deck/grading.ts';
import { dealMatching } from '../../../src/deck/matching.ts';

const share = (correct: number[], chosen: number[]): number =>
    shareOf(compareChoice(correct, chosen));

test('multiple choice: every wrong tick and every missing one costs', () => {
    assert.equal(share([0, 2, 4], [4, 2, 0]), 1);
    assert.equal(share([2], [2, 0]), 0.5);
    assert.equal(share([0, 1], [0]), 0.5);
    assert.equal(share([1], []), 0);
});

test('matching: more pairs than needed cost too, the same pair counts once', () => {
    const solution = [
        [0, 2],
        [1, 3],
    ] as const;
    assert.equal(shareOf(comparePairs(solution, solution)), 1);
    assert.equal(shareOf(comparePairs(solution, [[0, 2]])), 0.5);
    assert.equal(shareOf(comparePairs(solution, [...solution, [0, 3], [1, 2]])), 0.5);
    assert.equal(shareOf(comparePairs(solution, [...solution, [0, 2]])), 1);
});

test('dealing a matching card: every tile once, the solution points at them', () => {
    const { tiles, left, solution, reuseLeft, reuseRight } = dealMatching({
        question: 'Was ist was?',
        pairs: [
            { left: 'Hund', right: 'Säugetier' },
            { left: 'Katze', right: 'Säugetier' },
            { left: null, right: 'Fisch' },
        ],
    });
    assert.deepEqual(tiles.slice(0, left), ['Hund', 'Katze']);
    assert.deepEqual(tiles.slice(left).toSorted(), ['Fisch', 'Säugetier']);
    assert.deepEqual(
        solution.map((pair) => pair.map((tile) => tiles[tile])),
        [
            ['Hund', 'Säugetier'],
            ['Katze', 'Säugetier'],
        ]
    );
    assert.deepEqual([reuseLeft, reuseRight], [false, true]);
});
