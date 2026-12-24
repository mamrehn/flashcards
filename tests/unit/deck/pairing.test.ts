import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Pairing, type PairingRules } from '../../../src/deck/pairing.ts';

/** Two terms (0, 1) and three assignments (2, 3, 4). */
function newPairing(rules: Partial<PairingRules> = {}): Pairing {
    return new Pairing({ left: 2, tileCount: 5, reuseLeft: false, reuseRight: false, ...rules });
}

describe('pairing terms and assignments', () => {
    test('works in either order', () => {
        const pairing = newPairing();
        pairing.pick('left', 0);
        pairing.pick('right', 3);
        pairing.pick('right', 2);
        pairing.pick('left', 1);
        assert.deepEqual(pairing.pairs, [
            [0, 3],
            [1, 2],
        ]);
    });

    test('a second tap on the same side moves the selection, on the same tile ends it', () => {
        const pairing = newPairing();
        pairing.pick('left', 0);
        pairing.pick('left', 1);
        assert.equal(pairing.isSelected('left', 0), false);
        assert.equal(pairing.isSelected('left', 1), true);
        pairing.pick('left', 1);
        assert.equal(pairing.isSelected('left', 1), false);
        assert.deepEqual(pairing.pairs, []);
    });

    test('paired tiles are used up until the pair is parted', () => {
        const pairing = newPairing();
        pairing.pick('left', 0);
        pairing.pick('right', 3);
        assert.deepEqual(pairing.loose('left'), [1]);
        assert.deepEqual(pairing.loose('right'), [2, 4]);
        assert.equal(pairing.canPairMore, true);
        pairing.pick('left', 1);
        pairing.pick('right', 4);
        assert.equal(pairing.canPairMore, false);
        pairing.unpair([0, 3]);
        assert.deepEqual(pairing.pairs, [[1, 4]]);
        assert.deepEqual(pairing.loose('left'), [0]);
        assert.equal(pairing.canPairMore, true);
    });

    test('tiles that fit more than once stay, but the same pair is made only once', () => {
        const pairing = newPairing({ reuseRight: true });
        for (const term of [0, 0, 1]) {
            pairing.pick('left', term);
            pairing.pick('right', 2);
        }
        assert.deepEqual(pairing.pairs, [
            [0, 2],
            [1, 2],
        ]);
        assert.deepEqual(pairing.loose('right'), [2, 3, 4]);
        assert.deepEqual(pairing.loose('left'), []);
    });

    test('there may be a limit', () => {
        const pairing = newPairing({ maxPairs: 1 });
        pairing.link([0, 2]);
        assert.equal(pairing.canPairMore, false);
        pairing.unpair([0, 2]);
        assert.equal(pairing.canPairMore, true);
    });
});
