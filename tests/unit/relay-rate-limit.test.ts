/**
 * The rate limiter of the relay. It once disconnected poll hosts mid-lesson: a
 * host that comes back to a full classroom sends one `append_option` per player
 * in a single loop, and a flat per-second limit first dropped those options and
 * then cut the connection.
 */
import { describe, it, type TestContext } from 'node:test';
import { HOST_APPEND_BATCH, HOST_APPEND_INTERVAL_MS } from '../../src/poll/host/append-queue.ts';
import {
    assert,
    hostRoom,
    joinRoom,
    RelayClient,
    type RunningRelay,
    sleep,
    startRelay,
    stopRelay,
} from '../helpers/relay.ts';

const CLASS_SIZE = 65;

async function relayFor(t: TestContext): Promise<RunningRelay> {
    const relay = await startRelay();
    t.after(() => stopRelay(relay));
    return relay;
}

/** A host in the middle of a poll about the players, where options may be added. */
async function hostWithActivePoll(relay: RunningRelay): Promise<RelayClient> {
    const { host, roomId } = await hostRoom(relay);
    const { player } = await joinRoom(relay, roomId);
    const meta = JSON.stringify({ picksPerVoter: 3, revealCount: 3, source: 'players' });
    host.send({
        type: 'start_question',
        question: 'Wer hat die Klasse gerettet?',
        options: [`__POLL_META__:${meta}`, 'Anna'],
        index: 0,
        total: 1,
        duration: 60,
    });
    await player.next('question');
    return host;
}

// Every case has a relay of its own, so they can run side by side.
describe('rate limiter of the relay', { concurrency: true }, () => {
    it('survives a full classroom of options at once', async (t) => {
        const host = await hostWithActivePoll(await relayFor(t));
        for (let index = 0; index < CLASS_SIZE; index++) {
            host.send({ type: 'append_option', option: `Nachzuegler${index}` });
        }
        await sleep(1200);
        assert.ok(host.isOpen, 'the connection must survive the burst');
    });

    // The burst above may still lose a few options once the bucket is empty;
    // surviving it is the job of the relay, delivering every option that of the
    // poll's queue. If one side is retuned without the other, late-joiners
    // start to vanish from the ballot.
    it('accepts every option at the pace of the poll host', async (t) => {
        const host = await hostWithActivePoll(await relayFor(t));
        for (let sent = 0; sent < CLASS_SIZE; sent += HOST_APPEND_BATCH) {
            const batch = Math.min(HOST_APPEND_BATCH, CLASS_SIZE - sent);
            for (let index = 0; index < batch; index++) {
                host.send({ type: 'append_option', option: `Paced${sent + index}` });
            }
            await sleep(HOST_APPEND_INTERVAL_MS);
        }
        await sleep(300);
        assert.ok(host.isOpen);
        assert.deepEqual(host.all('error'), [], 'a paced host must never be rate limited');
    });

    it('cuts off a sustained flood', async (t) => {
        const client = await RelayClient.connect(await relayFor(t));
        const flood = setInterval(() => {
            for (let index = 0; index < 50 && client.isOpen; index++) {
                client.send({ type: 'heartbeat' });
            }
        }, 10);
        await sleep(2500);
        clearInterval(flood);
        assert.notEqual(client.closeCode, null, '~5000 messages/s must end the connection');
    });

    it('leaves a normal client alone', async (t) => {
        const client = await RelayClient.connect(await relayFor(t));
        for (let index = 0; index < 12; index++) {
            client.send({ type: 'heartbeat' });
            await sleep(150);
        }
        assert.equal(client.closeCode, null, 'a normal cadence must never be throttled');
        assert.equal(client.all('heartbeat_ack').length, 12);
    });
});
