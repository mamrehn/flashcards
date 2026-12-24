/** Which screen a live page opens with. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LiveSession } from '../../../src/live/session-store.ts';
import { findStartingPoint } from '../../../src/live/starting-point.ts';

const PLAYER: LiveSession = { role: 'player', roomId: 'AB12', sessionId: 's', name: 'Ada' };
const HOST: LiveSession = { role: 'host', roomId: 'AB12', sessionId: 's', name: null };

describe('a live page opens', () => {
    test('with the choice of a role, when nothing is known', () => {
        assert.deepEqual(findStartingPoint(null, null), { kind: 'choose' });
        assert.deepEqual(findStartingPoint(HOST, null), { kind: 'choose' });
    });

    test('on the seat, after a reload of a phone', () => {
        const back = { kind: 'resume', session: PLAYER };
        assert.deepEqual(findStartingPoint(PLAYER, null), back);
        assert.deepEqual(findStartingPoint(PLAYER, 'ab12'), back);
    });

    test('with the form for the room of an invitation', () => {
        const join = { kind: 'join', roomId: 'CD34' };
        assert.deepEqual(findStartingPoint(null, 'cd34'), { ...join, forgetsSession: false });
        assert.deepEqual(findStartingPoint(PLAYER, 'CD34'), { ...join, forgetsSession: true });
    });

    test('for a host who tries out the own link, and stays the host', () => {
        assert.deepEqual(findStartingPoint(HOST, 'AB12'), {
            kind: 'join',
            roomId: 'AB12',
            forgetsSession: false,
        });
    });
});
