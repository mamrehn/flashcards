/** Latecomers on their way onto a running ballot: quick, but never too many at once. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import {
    AppendQueue,
    HOST_APPEND_BATCH,
    HOST_APPEND_INTERVAL_MS,
} from '../../../src/poll/host/append-queue.ts';

const CLASS = Array.from({ length: HOST_APPEND_BATCH * 2 + 1 }, (_, index) => `Kind ${index + 1}`);

/** A line to the relay that remembers what went through. */
class Line {
    isOpen = true;
    readonly sent: string[] = [];
    readonly queue = new AppendQueue((name) => {
        if (this.isOpen) this.sent.push(name);
        return this.isOpen;
    });

    /** Everybody at once, as the host learns about them after a break. */
    addClass(): this {
        for (const name of CLASS) this.queue.add(name);
        return this;
    }
}

const waitForNextBatch = (): void => {
    mock.timers.tick(HOST_APPEND_INTERVAL_MS);
};

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
});

describe('names for a running ballot', () => {
    test('a single one is sent at once', () => {
        const { queue, sent } = new Line();
        queue.add('Ada');
        assert.deepEqual(sent, ['Ada']);
    });

    test('a whole class arrives bit by bit, complete and in order', () => {
        const { sent } = new Line().addClass();
        assert.equal(sent.length, HOST_APPEND_BATCH);
        waitForNextBatch();
        assert.equal(sent.length, HOST_APPEND_BATCH * 2);
        waitForNextBatch();
        assert.deepEqual(sent, CLASS);
    });

    test('nobody is lost while the line is down', () => {
        const line = new Line();
        line.isOpen = false;
        line.addClass();
        assert.deepEqual(line.sent, []);
        line.isOpen = true;
        line.queue.flush();
        waitForNextBatch();
        waitForNextBatch();
        assert.deepEqual(line.sent, CLASS);
    });

    test('those of one vote do not end up in the next one, and the pace stays', () => {
        const { queue, sent } = new Line().addClass();
        queue.clear();
        queue.add('Ada');
        assert.equal(sent.length, HOST_APPEND_BATCH);
        waitForNextBatch();
        assert.deepEqual(sent.slice(HOST_APPEND_BATCH), ['Ada']);
    });
});
