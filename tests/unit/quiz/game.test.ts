import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Game } from '../../../src/quiz/host/game.ts';
import type { LiveQuestion } from '../../../src/quiz/host/live-question.ts';
import { Players } from '../../../src/quiz/host/players.ts';

function question(...topics: string[]): LiveQuestion {
    return {
        question: 'Was stimmt?',
        code: '',
        codeLanguage: '',
        options: ['ja', 'nein'],
        correct: [0],
        matching: null,
        topics,
        seconds: 20,
    };
}

const GOAL = { percent: 75, isShown: true };

function newGame(count: number): Game {
    const questions = Array.from({ length: count - 1 }, () => question('Netze'));
    return new Game([question('Netze', 'Technik'), ...questions], GOAL);
}

function room(...names: string[]): Players {
    const players = new Players();
    for (const name of names) {
        players.enter({ sessionId: name, name, avatar: '', score: 0 });
    }
    return players;
}

const scores = (players: Players): number[] => players.all.map(({ score }) => Math.round(score));

describe('the course of a game', () => {
    test('every fifth question and the last one count double', () => {
        const game = newGame(12);
        const doubles = Array.from({ length: 12 }, (_, index) => index).filter((index) =>
            game.isDouble(index)
        );
        assert.deepEqual(doubles, [4, 9, 11]);
    });

    test('calling the last question makes the next one the last', () => {
        const game = newGame(12);
        game.next();
        assert.equal(game.roundsLeft, 10);
        game.skipToLast();
        assert.equal(game.index, 2);
        assert.equal(game.roundCount, 3);
        assert.equal(game.isLastRound, true);
        assert.equal(game.isDouble(2), true);
    });
});

describe('the result of a round', () => {
    test('points for right answers, with the bonus for speed', () => {
        const players = room('Mia', 'Ben', 'Cem');
        players.takeAnswer('Mia', [0], 0);
        players.takeAnswer('Ben', [0, 1], null);
        const game = newGame(3);
        game.score(players);
        assert.deepEqual(scores(players), [150, 50, 0]);
        assert.deepEqual(
            players.ranking.map(({ name, rank }) => [name, rank]),
            [
                ['Mia', 1],
                ['Ben', 2],
                ['Cem', 3],
            ]
        );
    });

    test('the class: all who could answer, also those who answered and left', () => {
        const players = room('Mia', 'Ben', 'Cem', 'Dea');
        players.takeAnswer('Mia', [0], 0);
        players.leave('Mia');
        players.leave('Dea');
        const game = newGame(3);
        game.score(players);
        // Mia is right, Ben and Cem had their chance, Dea was gone.
        assert.deepEqual(game.team, { percent: 33, goal: 75 });
        assert.equal(game.lastPercent, 33);
    });

    test('topics: what went best comes first', () => {
        const players = room('Mia');
        const game = newGame(2);
        players.takeAnswer('Mia', [0], 0);
        game.score(players);
        players.forgetAnswers();
        game.next();
        game.score(players);
        assert.deepEqual(game.topics, [
            { name: 'Technik', percent: 100 },
            { name: 'Netze', percent: 50 },
        ]);
        assert.deepEqual(game.team.percent, 50);
        assert.equal(game.lastPercent, 0);
    });

    test('places: how far someone has moved up, never down', () => {
        const players = room('Mia', 'Ben');
        const game = newGame(3);
        players.takeAnswer('Mia', [0], 0);
        game.score(players);
        assert.deepEqual(players.find('Ben')?.place, { rank: 2, up: 0 });
        players.forgetAnswers();
        game.next();
        players.takeAnswer('Ben', [0], 0);
        game.score(players);
        assert.deepEqual(players.find('Ben')?.place, { rank: 1, up: 1 });
        assert.deepEqual(players.find('Mia')?.place, { rank: 2, up: 0 });
    });
});
