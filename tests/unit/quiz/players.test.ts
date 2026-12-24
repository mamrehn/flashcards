import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Players } from '../../../src/quiz/host/players.ts';

const arrival = (name: string, score = 0) => ({ sessionId: name, name, avatar: '', score });

function room(...names: string[]): Players {
    const players = new Players();
    for (const name of names) players.enter(arrival(name));
    return players;
}

describe('who a round waits for', () => {
    test('someone who answers and leaves does not stand in for someone still thinking', () => {
        const players = room('Mia', 'Ben');
        assert.equal(players.haveAllAnswered, false);
        players.takeAnswer('Mia', [0], 1);
        players.leave('Mia');
        assert.equal(players.answerCount, 1);
        assert.equal(players.haveAllAnswered, false);
        players.takeAnswer('Ben', [1], 2);
        assert.equal(players.haveAllAnswered, true);
    });

    test('an empty room does not end a round', () => {
        const players = room('Mia');
        players.leave('Mia');
        assert.equal(players.haveAllAnswered, false);
    });

    test('the first answer counts, until the next question', () => {
        const players = room('Mia');
        players.takeAnswer('Mia', [0], 1);
        players.takeAnswer('Mia', [1], 2);
        assert.deepEqual(players.find('Mia')?.answer, [0]);
        players.forgetAnswers();
        assert.equal(players.find('Mia')?.answer, null);
    });
});

describe('coming back', () => {
    test('points and figure stay, whatever the relay remembers', () => {
        const players = room('Mia');
        players.change('Mia', { score: 250, avatar: '👩‍🚀' });
        players.leave('Mia');
        players.enter({ ...arrival('Mia', 100), name: 'Mia 2' });
        const { name, score, avatar, isConnected } = players.find('Mia') ?? {};
        assert.deepEqual(
            { name, score, avatar, isConnected },
            { name: 'Mia 2', score: 250, avatar: '👩‍🚀', isConnected: true }
        );
    });

    test('after a dropout of the host, answers count only for the question being asked', () => {
        const state = {
            ...arrival('Mia'),
            isConnected: false,
            hasAnswered: true,
            currentAnswer: [0],
        };
        const later = room('Mia');
        later.catchUp([state], false);
        assert.equal(later.find('Mia')?.answer, null);
        const during = room('Mia');
        during.catchUp([state], true);
        assert.deepEqual(during.find('Mia')?.answer, [0]);
        assert.equal(during.find('Mia')?.secondsTaken, null);
        assert.equal(during.find('Mia')?.isConnected, false);
    });
});
