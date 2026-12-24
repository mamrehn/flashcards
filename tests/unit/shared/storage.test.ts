/** The storage of the browser, which may be forbidden or full. */
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { browserStorage } from '../../../src/shared/storage.ts';

function useStorage(storage: () => unknown): void {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: storage });
}

afterEach(() => {
    mock.restoreAll();
    useStorage(() => undefined);
});

describe('the storage', () => {
    test('keeps what it is given', () => {
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => values.delete(key),
        };
        useStorage(() => storage);
        assert.equal(browserStorage.writeJson('a', [1]), true);
        assert.deepEqual(browserStorage.readJson('a'), [1]);
        browserStorage.remove('a');
        assert.equal(browserStorage.read('a'), null);
        browserStorage.write('a', '{broken');
        assert.equal(browserStorage.readJson('a'), undefined);
    });

    test('can be forbidden: then there is nothing, and nothing breaks', () => {
        const log = mock.method(console, 'error', () => null);
        useStorage(() => {
            throw new Error('forbidden');
        });
        assert.equal(browserStorage.read('a'), null);
        assert.equal(browserStorage.write('a', 'b'), false);
        assert.equal(log.mock.callCount(), 1);
        assert.doesNotThrow(() => {
            browserStorage.remove('a');
        });
    });
});
