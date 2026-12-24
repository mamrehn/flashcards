/**
 * Rules that pages and relay both have to know. The pages only import types from
 * the relay, so each side has a copy of its own: here they are held together.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    MAX_ANSWER_INDICES,
    MAX_OPTION_CHARS,
    MAX_OPTIONS_PER_QUESTION,
    MAX_QUESTION_CHARS,
} from '../../server/src/limits.ts';
import { isMusicChoice } from '../../server/src/music-vote.ts';
import { sanitizeAvatar, sanitizeName } from '../../server/src/sanitize.ts';
import type { ChoiceCard } from '../../src/deck/card.ts';
import { MAX_OPTIONS } from '../../src/poll/host/vote.ts';
import { avatarEmoji, JOBS, PEOPLE } from '../../src/quiz/avatar.ts';
import { readQuizCards } from '../../src/quiz/host/quiz-card.ts';
import { findRelayProblem } from '../../src/quiz/host/setup/relay-limits.ts';
import { MUSIC_CHOICES } from '../../src/quiz/music-themes.ts';
import { sanitizePlayerName } from '../../src/shared/player-name.ts';

/** With texts of these lengths. */
const card = (question: number, code: number, option: number): ChoiceCard => ({
    question: 'q'.repeat(question),
    code: 'c'.repeat(code),
    options: ['o'.repeat(option), 'b'],
    correct: [0],
});

const withPairs = (count: number): object => ({
    question: `${count} pairs`,
    pairs: Array.from({ length: count }, (_, index) => ({
        left: `term ${index}`,
        right: `assignment ${index}`,
    })),
});

describe('pages and relay agree on', () => {
    test('every figure that can be built', () => {
        for (const { id: person } of PEOPLE) {
            for (const job of [null, ...JOBS.map(({ id }) => id)]) {
                const avatar = avatarEmoji({ person, job });
                assert.equal(sanitizeAvatar(avatar), avatar, `${person}, ${job ?? 'no job'}`);
            }
        }
    });

    test('what is left of a name', () => {
        for (const name of [
            'Ayşe 😀',
            "D'Angelo-Maria",
            'Łukasz  Nguyễn ',
            '👨\u{200D}👩\u{200D}👧 🇩🇪',
            '<b>Ben</b>',
            'a\u{0301}\u{0302}\u{0303}\u{0304}',
            '\u{202E}Mia\u{0007}',
            '𝒜'.repeat(80),
            'x'.repeat(600),
        ]) {
            assert.equal(sanitizePlayerName(name), sanitizeName(name), JSON.stringify(name));
        }
    });

    test('the music there is', () => {
        for (const { id } of MUSIC_CHOICES) assert.ok(isMusicChoice(id), id);
    });

    test('how long the texts of a question may be', () => {
        const longest = card(MAX_QUESTION_CHARS, MAX_QUESTION_CHARS, MAX_OPTION_CHARS);
        assert.equal(findRelayProblem([longest]), null);
        for (const tooLong of [
            card(MAX_QUESTION_CHARS + 1, 1, 1),
            card(1, MAX_QUESTION_CHARS + 1, 1),
            card(1, 1, MAX_OPTION_CHARS + 1),
        ]) {
            assert.notEqual(findRelayProblem([tooLong]), null);
        }
    });

    test('how many pairs an answer may have', () => {
        const most = MAX_ANSWER_INDICES / 2;
        const { cards, skipped } = readQuizCards([withPairs(most), withPairs(most + 1)]);
        assert.deepEqual(
            cards.map(({ question }) => question),
            [`${most} pairs`]
        );
        assert.equal(skipped, 1);
    });

    test('how many people can be up for election', () => {
        // The rules of the poll travel as one more option.
        assert.ok(MAX_OPTIONS + 1 <= MAX_OPTIONS_PER_QUESTION);
    });
});
