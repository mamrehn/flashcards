/** What a phone says about answers and players. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    avatarEmoji,
    DEFAULT_AVATAR,
    JOBS,
    parseAvatar,
    PEOPLE,
} from '../../../src/quiz/avatar.ts';
import { randomPlayerName } from '../../../src/quiz/host/random-names.ts';
import {
    byTopic,
    countScored,
    type OwnRound,
    parseRounds,
} from '../../../src/quiz/player/own-rounds.ts';
import { type Verdict, verdictLine, verdictOn } from '../../../src/quiz/player/verdict.ts';
import type { Solution } from '../../../src/quiz/scoring.ts';
import { formatPoints, placesUpText, pointsText } from '../../../src/quiz/wording.ts';

describe('the verdict', () => {
    const one: Solution = { correct: [0], matching: null };
    const two: Solution = { correct: [0, 2], matching: null };
    const three: Solution = {
        correct: [0, 3, 1, 4, 2, 5],
        matching: { left: 3, pairs: 3, reuseLeft: false, reuseRight: false },
    };
    const cases: readonly [Solution, number[], Verdict, string][] = [
        [one, [0], 'correct', ''],
        [one, [1], 'incorrect', 'Richtig ist'],
        [one, [], 'none', 'Richtig ist'],
        [one, [0, 1], 'partial', '1 von 2 richtig ausgewählt'],
        [two, [2, 0], 'correct', 'Beide richtig ausgewählt.'],
        [two, [0], 'partial', '1 von 2 richtig ausgewählt'],
        [two, [0, 1, 2], 'partial', '2 von 3 richtig ausgewählt'],
        [two, [1, 3], 'incorrect', 'Richtig sind'],
        [three, [0, 3, 1, 4, 2, 5], 'correct', 'Alle drei Paare richtig.'],
        [three, [0, 3, 1, 5], 'partial', '1 von 3 Paaren richtig'],
    ];
    for (const [solution, answer, verdict, line] of cases) {
        test(`${verdict}: "${line}"`, () => {
            assert.equal(verdictOn(solution, answer), verdict);
            assert.equal(verdictLine(solution, answer), line);
        });
    }
});

test('own results by topic: partly right counts like fully right', () => {
    const rounds: OwnRound[] = [
        { index: 0, topics: ['Netze'], state: 'open' },
        { index: 1, topics: ['Netze', 'Python'], state: 'part' },
        { index: 2, topics: [], state: 'full' },
    ];
    assert.equal(countScored(rounds), 2);
    assert.deepEqual(
        byTopic(rounds).map(({ name, rounds: { length } }) => [name, length]),
        [
            ['Python', 1],
            ['Netze', 2],
        ]
    );
});

test('own results from storage: what is not well-formed is left out', () => {
    const round: OwnRound = { index: 1, topics: ['Netze'], state: 'part' };
    assert.deepEqual(parseRounds([round]), [round]);
    assert.deepEqual(parseRounds([null, 1, { ...round, state: 'old' }, { index: 2 }, round]), [
        round,
    ]);
    assert.deepEqual(parseRounds([{ ...round, topics: ['Netze', null, 3] }]), [round]);
    for (const broken of [undefined, null, 'x', {}]) assert.deepEqual(parseRounds(broken), []);
});

describe('the figure of a player', () => {
    test('every one can be read back', () => {
        const jobs = [null, ...JOBS.map(({ id }) => id)];
        for (const { id: person } of PEOPLE) {
            for (const job of jobs) {
                assert.deepEqual(parseAvatar(avatarEmoji({ person, job })), { person, job });
            }
        }
    });

    test('anything else is refused', () => {
        for (const text of ['', 'Mia', '🚀', '🧑‍🚀‍🚀', '🧑‍🦄']) {
            assert.equal(parseAvatar(text), null);
        }
        assert.equal(avatarEmoji(DEFAULT_AVATAR), '🧑');
    });
});

test('a random name is free, however many are taken', () => {
    const taken = new Set<string>();
    for (let count = 0; count < 400; count++) {
        const name = randomPlayerName(taken);
        assert.equal(taken.has(name), false);
        assert.match(name, /^([A-Z])[a-z]+ \1[a-z]+(?: \d+)?$/);
        taken.add(name);
    }
});

test('points and places in words', () => {
    assert.equal(formatPoints(1234.5), '1\u{202F}235');
    assert.equal(pointsText(1.2), '1 Punkt');
    assert.equal(pointsText(0), '0 Punkte');
    assert.equal(placesUpText(1), '1 Platz nach vorn');
    assert.equal(placesUpText(3), '3 Plätze nach vorn');
});
