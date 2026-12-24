/** Who wins: the rules of a poll and how its ballots are counted. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decodeMeta, encodeMeta, type PollMeta, toPollMeta } from '../../../src/poll/poll-meta.ts';
import { countBallots } from '../../../src/poll/ranking.ts';

const PEOPLE = ['Ada', 'Ben', 'Cleo', 'Dan'];
const ELECTION: PollMeta = { picksPerVoter: 1, revealCount: 1, source: 'players' };

/** "1. Ada 3" for every place that is shown. */
const result = (ballots: number[][], rules: Partial<PollMeta> = {}, options = PEOPLE): string[] =>
    countBallots(options, ballots, { ...ELECTION, ...rules }).map(
        ({ rank, label, points }) => `${rank}. ${label} ${points}`
    );

describe('an election with one vote per person', () => {
    test('the most votes win, and only the winner is shown', () => {
        assert.deepEqual(result([[2], [1], [2]]), ['1. Ben 2']);
    });

    test('a tie is shown as a tie, never decided by the order of the names', () => {
        assert.deepEqual(result([[3], [1], [3], [1], [2]]), ['1. Ada 2', '1. Cleo 2']);
    });

    test('after a tie the next place is left out', () => {
        const ballots = [[1], [1], [2], [2], [3]];
        assert.deepEqual(result(ballots, { revealCount: 2 }), ['1. Ada 2', '1. Ben 2']);
        assert.deepEqual(result(ballots, { revealCount: 3 }), [
            '1. Ada 2',
            '1. Ben 2',
            '3. Cleo 1',
        ]);
    });

    test('nobody is shown with 0 votes, unless everything is asked for', () => {
        assert.deepEqual(result([[1]], { revealCount: 3 }), ['1. Ada 1']);
        assert.deepEqual(result([], { revealCount: 3 }), []);
        assert.equal(result([[1]], { revealCount: 'all' }).length, PEOPLE.length);
    });

    test('a ballot counts once, whatever it says', () => {
        // Two picks where one is allowed, the rules as a pick, nobody, someone who is not there.
        assert.deepEqual(result([[2, 1], [0], [], [99], [-1]]), ['1. Ben 1']);
    });
});

describe('a poll with several favourites', () => {
    const three = { picksPerVoter: 3, revealCount: 'all' } as const;

    test('the first favourite counts the most', () => {
        const ballots = [
            [1, 2, 3],
            [2, 1],
        ];
        assert.deepEqual(result(ballots, three), ['1. Ada 5', '1. Ben 5', '3. Cleo 1', '4. Dan 0']);
    });

    test('naming someone twice gives no extra points', () => {
        assert.deepEqual(result([[4, 4, 4]], { ...three, revealCount: 1 }), ['1. Dan 3']);
    });

    test('how often someone was named is counted as well', () => {
        const [first] = countBallots(PEOPLE, [[1, 2], [3, 1], [1]], { ...ELECTION, ...three });
        assert.deepEqual(first, { label: 'Ada', points: 8, mentions: 3, rank: 1 });
    });
});

test('for typed answers a 0 says something, as soon as anyone has voted', () => {
    const rules = { source: 'fixed', revealCount: 3 } as const;
    assert.deepEqual(result([[1]], rules, ['Zoo', 'Kino']), ['1. Zoo 1', '2. Kino 0']);
    assert.deepEqual(result([], rules, ['Zoo', 'Kino']), []);
});

describe('the rules on their way to the phones', () => {
    test('arrive as they were sent', () => {
        for (const meta of [
            ELECTION,
            { ...ELECTION, revealCount: 'all', source: 'fixed' } as const,
        ]) {
            assert.deepEqual(decodeMeta(encodeMeta(meta)), meta);
        }
    });

    test('are not found in a quiz or in anything damaged', () => {
        const texts = [
            undefined,
            '',
            'Ada',
            '__POLL_META__:',
            '__POLL_META__:{',
            '__POLL_META__:[]',
        ];
        for (const text of texts) assert.equal(decodeMeta(text), null);
        assert.equal(toPollMeta({ picksPerVoter: 0, revealCount: 1 }), null);
        assert.equal(toPollMeta({ picksPerVoter: 1, revealCount: 'some' }), null);
    });
});
