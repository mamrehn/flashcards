/**
 * The protocol of the relay: input validation (no message may crash the
 * process), one seat per connection, cleaned names and avatars, host authority,
 * locked rooms with knock/admit/assign, secret ballots, renames by the host,
 * and a question that goes on after a restart of the server.
 */
import { after, before, describe, it } from 'node:test';
import type { StartQuestionMessage } from '../../server/src/protocol.ts';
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

const question = (extra: Partial<StartQuestionMessage> = {}): StartQuestionMessage => ({
    type: 'start_question',
    question: 'Q',
    options: ['a', 'b'],
    index: 0,
    total: 1,
    duration: 10,
    ...extra,
});

// Every case opens rooms of its own, so they can share one relay side by side.
describe('relay server protocol', { concurrency: true }, () => {
    let relay: RunningRelay;
    before(async () => {
        relay = await startRelay();
    });
    after(() => stopRelay(relay));

    const connect = (): Promise<RelayClient> => RelayClient.connect(relay);

    async function knock(roomCode: string, playerName: string): Promise<RelayClient> {
        const client = await connect();
        client.send({ type: 'join', roomCode, playerName });
        return client;
    }

    it('never crashes on malformed messages', async () => {
        const { host, roomId } = await hostRoom(relay);
        const attacker = await connect();
        for (const payload of [
            'null',
            '1',
            '"x"',
            '[]',
            '{}',
            '{"type":1}',
            '{"type":"__proto__"}',
            '{"type":"constructor"}',
            '{"type":"toString"}',
            '{"type":"join","roomCode":1}',
            '{"type":"join","roomCode":{"a":1}}',
            '{"type":"join","roomCode":null,"sessionId":7}',
            '{"type":"reconnect_host","roomId":1,"sessionId":[]}',
            '{"type":"restore_room","roomId":"ZZZZ","sessionId":"sess-x","players":[null,1,"x",{"id":5}]}',
            '{"type":"submit_answer","answerData":null}',
            '{"type":"resolve_join","requestId":{}}',
            '{"type":"rename_player","sessionId":null,"name":{}}',
        ]) {
            attacker.sendRaw(payload);
        }
        // Host-only handlers with junk, sent from a real host.
        for (const payload of [
            '{"type":"send_results","leaderboard":[null,1,"x"],"playerScores":null,"correct":"x"}',
            '{"type":"send_results","playerScores":"abc","leaderboard":{}}',
            '{"type":"start_question","question":"Q","options":null}',
            '{"type":"collect_ballots"}',
            '{"type":"set_room_lock","locked":"yes"}',
        ]) {
            host.sendRaw(payload);
        }
        await sleep(300);
        assert.equal(relay.process.exitCode, null, 'the server must still be running');
        // And still serving: a fresh join works.
        const { joined } = await joinRoom(relay, roomId);
        assert.equal(joined.type, 'joined');
        assert.equal(await attacker.nextErrorCode(), 'BAD_MESSAGE');
    });

    it('gives one seat per connection', async () => {
        const { host, roomId } = await hostRoom(relay);
        const player = await connect();
        for (let index = 0; index < 5; index++) {
            player.send({ type: 'join', roomCode: roomId, playerName: 'G' });
        }
        await player.next('joined');
        assert.equal(await player.nextErrorCode(), 'ALREADY_JOINED');
        await sleep(150);
        assert.equal(host.all('player_joined').length, 1);
        player.close();
        const { playerCount } = await host.next('player_left');
        assert.equal(playerCount, 0, 'no ghost stays connected');
    });

    it('keeps names in any script but drops emoji, and lists the avatars it takes', async () => {
        const { roomId } = await hostRoom(relay);
        for (const [input, expected] of [
            ['Ayşe 😀', 'Ayşe'],
            ['Łukasz Nguyễn', 'Łukasz Nguyễn'],
            ["D'Angelo-Maria", "D'Angelo-Maria"],
            ['👨\u{200D}👩\u{200D}👧 🇩🇪', 'Spieler'],
            ['<script>x</script>', 'scriptxscript'],
        ] as const) {
            const { joined } = await joinRoom(relay, roomId, { playerName: input });
            assert.equal(joined.playerName, expected, `name for ${JSON.stringify(input)}`);
        }
        const astronaut = '\u{1F9D1}\u{200D}\u{1F680}';
        const unknown = await joinRoom(relay, roomId, { avatar: 'NOT-AN-AVATAR' });
        assert.equal(unknown.joined.avatar, '');
        const known = await joinRoom(relay, roomId, { avatar: astronaut });
        assert.equal(known.joined.avatar, astronaut);
    });

    it('reports an unknown room with a machine-readable code', async () => {
        const player = await knock('QQQQ', 'A');
        assert.equal(await player.nextErrorCode(), 'ROOM_NOT_FOUND');
    });

    it('takes the powers from a host socket that was replaced', async () => {
        const { host, roomId, sessionId } = await hostRoom(relay);
        const { player } = await joinRoom(relay, roomId);
        const successor = await connect();
        successor.send({ type: 'reconnect_host', roomId, sessionId });
        await successor.next('host_reconnected');
        await sleep(100);
        assert.equal(host.closeCode, 4000, 'the old host socket is closed as replaced');
        successor.send(question());
        assert.equal((await player.next('question')).question, 'Q');
    });

    it('relays a code snippet with its question, and only then', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player } = await joinRoom(relay, roomId);
        const code = 'for i in range(3):\n    print(i)';

        host.send(question({ code }));
        const withCode = await player.next('question');
        assert.equal(withCode.code, code, 'line breaks and indentation survive the relay');

        host.send(question());
        const plain = await player.next('question');
        assert.equal('codeLanguage' in plain, false);
        assert.equal('code' in plain, false, 'plain questions keep their old shape');

        host.send(question({ code: 'x'.repeat(4001) }));
        assert.equal(await host.nextErrorCode(), 'QUESTION_INVALID');
        host.sendRaw({ ...question(), code: 42 });
        assert.equal(await host.nextErrorCode(), 'QUESTION_INVALID');

        host.send(question({ code, codeLanguage: 'python' }));
        assert.equal((await player.next('question')).codeLanguage, 'python');
        host.send(question({ code, codeLanguage: '<x>' }));
        const dropped = await player.next('question');
        assert.equal(dropped.code, code, 'an invalid language still shows the code');
        assert.equal('codeLanguage' in dropped, false);
    });

    it('relays the layout of a matching round and refuses a broken one', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player } = await joinRoom(relay, roomId);
        const options = ['Deutschland', 'Frankreich', 'Paris', 'Berlin', 'Rom'];
        host.sendRaw({
            ...question({ options }),
            matching: { left: 2, pairs: 2, reuseLeft: false, reuseRight: 'yes', extra: 1 },
        });
        const received = await player.next('question');
        assert.deepEqual(received.options, options);
        assert.deepEqual(received.matching, {
            left: 2,
            pairs: 2,
            reuseLeft: false,
            reuseRight: false,
        });

        // An answer is a flat pair list [term, assignment, …].
        player.send({ type: 'submit_answer', answerData: [0, 3, 1, 2] });
        const answered = await host.next('player_answered');
        assert.ok(!answered.anonymous);
        assert.deepEqual(answered.answerData, [0, 3, 1, 2]);

        for (const matching of [
            { left: 5, pairs: 1 }, // no assignments left
            { left: 0, pairs: 1 },
            { left: 2, pairs: 11 }, // more pairs than an answer can carry
            'x',
        ]) {
            host.sendRaw({ ...question({ options }), matching });
            assert.equal(await host.nextErrorCode(), 'QUESTION_INVALID');
        }
        host.send(question());
        assert.equal('matching' in (await player.next('question')), false);
    });

    it('lets the host decide who enters a locked room', async () => {
        const { host, roomId } = await hostRoom(relay);
        host.send({ type: 'set_room_lock', locked: true });
        assert.equal((await host.next('room_lock')).locked, true);

        const ben = await knock(roomId, 'Ben');
        await ben.next('join_pending');
        const request = await host.next('join_request');
        assert.equal(request.name, 'Ben');
        host.send({ type: 'resolve_join', requestId: request.requestId, decision: 'admit' });
        assert.equal((await ben.next('joined')).playerName, 'Ben');

        const eve = await knock(roomId, 'Eve');
        const { requestId } = await host.next('join_request');
        host.send({ type: 'resolve_join', requestId, decision: 'deny' });
        assert.equal(await eve.nextErrorCode(), 'JOIN_DENIED');

        // Unlocking admits whoever is still waiting.
        const late = await knock(roomId, 'Late');
        await host.next('join_request');
        host.send({ type: 'set_room_lock', locked: false });
        assert.equal((await late.next('joined')).playerName, 'Late');
    });

    it('keeps the seat of a player who drops out of a locked room', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player: anna, joined } = await joinRoom(relay, roomId, { playerName: 'Anna' });
        const { sessionId } = joined;
        host.send({ type: 'set_room_lock', locked: true });
        await host.next('room_lock');

        // Anna's laptop restarts with its storage intact: no knocking.
        anna.close();
        await host.next('player_left');
        const back = await connect();
        back.send({ type: 'join', roomCode: roomId, sessionId });
        assert.equal((await back.next('joined')).isReconnect, true);

        // She drops out again and comes back without her session (other
        // browser): the host puts her back on her own seat.
        back.close();
        await host.next('player_left');
        const otherBrowser = await knock(roomId, 'Anna2');
        const { requestId } = await host.next('join_request');
        host.send({ type: 'resolve_join', requestId, decision: 'assign', sessionId });
        const seat = await otherBrowser.next('joined');
        assert.equal(seat.sessionId, sessionId);
        assert.equal(seat.playerName, 'Anna', 'the seat keeps its name');

        // Nobody else gets a seat that is in use.
        await knock(roomId, 'Mallory');
        const mallory = await host.next('join_request');
        host.send({
            type: 'resolve_join',
            requestId: mallory.requestId,
            decision: 'assign',
            sessionId,
        });
        assert.equal(await host.nextErrorCode(), 'SEAT_TAKEN');
    });

    it('never tells the host who cast a secret ballot', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player: a } = await joinRoom(relay, roomId, { playerName: 'A' });
        const { player: b } = await joinRoom(relay, roomId, { playerName: 'B' });
        host.send(question({ options: ['meta', 'A', 'B'], duration: 0, anonymous: true }));
        const received = await a.next('question');
        assert.equal(received.anonymous, true);
        assert.equal(received.remaining, null, 'duration 0 is untimed');
        await b.next('question');

        a.send({ type: 'submit_answer', answerData: [2] });
        a.send({ type: 'submit_answer', answerData: [1] }); // a second ballot is ignored
        b.send({ type: 'submit_answer', answerData: [1, 2] });
        const first = await host.next('player_answered');
        assert.deepEqual(Object.keys(first).toSorted(), ['anonymous', 'sessionId', 'type']);
        await host.next('player_answered');

        host.send({ type: 'collect_ballots' });
        const { ballots } = await host.next('ballots');
        assert.deepEqual(ballots.map((ballot) => JSON.stringify(ballot)).toSorted(), [
            '[1,2]',
            '[2]',
        ]);

        // Closed: a late ballot is dropped.
        const { player: c } = await joinRoom(relay, roomId, { playerName: 'C' });
        c.send({ type: 'submit_answer', answerData: [1] });
        await sleep(150);
        assert.equal(host.all('player_answered').length, 2);
    });

    it('keeps a name given by the host across reconnects', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player, joined } = await joinRoom(relay, roomId, { playerName: 'Rude' });
        const { sessionId } = joined;
        host.send({ type: 'rename_player', sessionId, name: 'Brave Badger' });
        assert.equal((await player.next('name_changed')).name, 'Brave Badger');
        assert.equal((await host.next('player_renamed')).name, 'Brave Badger');

        host.send({ type: 'rename_player', sessionId, name: '🙂' });
        assert.equal(await host.nextErrorCode(), 'NAME_INVALID');

        player.close();
        const back = await connect();
        back.send({ type: 'join', roomCode: roomId, sessionId, playerName: 'Rude' });
        assert.equal((await back.next('joined')).playerName, 'Brave Badger');

        host.send(question());
        await back.next('question');
        host.send({ type: 'rename_player', sessionId, name: 'Neu' });
        assert.equal(await host.nextErrorCode(), 'RENAME_NOT_ALLOWED');
    });

    it('goes on with an interrupted question in a restored room', async () => {
        const host = await connect();
        host.send({
            type: 'restore_room',
            roomId: 'RSTR',
            sessionId: 'sess-restore-test',
            phase: 'result',
            questionIndex: 3,
            players: [
                { id: 'sess-p1', name: 'Pia', score: 120, hasAnswered: true },
                { id: 'sess-p2', name: 'Paul', score: 80, hasAnswered: false },
            ],
        });
        const { roomId, isRestored, players } = await host.next('host_reconnected');
        assert.equal(isRestored, true);
        assert.equal(players.length, 2);

        host.send(question({ index: 3, total: 5, duration: 12, resume: true }));
        const pia = await connect();
        pia.send({ type: 'join', roomCode: roomId, sessionId: 'sess-p1' });
        await pia.next('joined');
        const forPia = await pia.next('question');
        assert.equal(forPia.alreadySubmitted, true, 'answered before the restart');
        pia.send({ type: 'submit_answer', answerData: [0] });

        const paul = await connect();
        paul.send({ type: 'join', roomCode: roomId, sessionId: 'sess-p2' });
        assert.equal((await paul.next('question')).alreadySubmitted, false);
        paul.send({ type: 'submit_answer', answerData: [1] });
        assert.equal((await host.next('player_answered')).sessionId, 'sess-p2');
        await sleep(100);
        assert.equal(host.all('player_answered').length, 1, 'no second answer for Pia');
    });

    it('replays the final results to a player who reloads', async () => {
        const { host, roomId } = await hostRoom(relay);
        const { player, joined } = await joinRoom(relay, roomId);
        host.send(question({ index: 4 }));
        await player.next('question');
        host.send({
            type: 'send_results',
            correct: [0],
            isFinal: true,
            leaderboard: [{ name: 'Anna', score: 10 }],
        });
        await player.next('result');
        player.close();
        const back = await connect();
        back.send({ type: 'join', roomCode: roomId, sessionId: joined.sessionId });
        const replay = await back.next('result');
        assert.equal(replay.isFinal, true);
        assert.equal(replay.isReplay, true);
        assert.equal(replay.questionIndex, 4);
    });

    it('sends players their own place and the class result, nobody else’s', async () => {
        const { host, roomId } = await hostRoom(relay);
        const mia = await joinRoom(relay, roomId);
        const ben = await joinRoom(relay, roomId);
        host.sendRaw({ ...question(), categories: ['Netzwerke', 7] });
        const received = await mia.player.next('question');
        assert.deepEqual(received.categories, ['Netzwerke'], 'topics are relayed, cleaned');

        const place = { rank: 1, up: 1 };
        const team = { percent: 50, goal: 75 };
        host.sendRaw({
            type: 'send_results',
            correct: [0],
            isFinal: true,
            playerScores: { [mia.joined.sessionId]: 120, [ben.joined.sessionId]: 80 },
            playerPlaces: {
                [mia.joined.sessionId]: { ...place, name: 'x' },
                [ben.joined.sessionId]: { rank: '2' },
            },
            team,
        });
        const forMia = await mia.player.next('result');
        assert.deepEqual(forMia.place, place);
        assert.deepEqual(forMia.team, team);
        assert.equal(forMia.leaderboard, null);
        const forBen = await ben.player.next('result');
        assert.equal(forBen.place, undefined, 'an invalid place is dropped');

        mia.player.close();
        const back = await connect();
        back.send({ type: 'join', roomCode: roomId, sessionId: mia.joined.sessionId });
        const replay = await back.next('result');
        assert.deepEqual(replay.place, place);
        assert.deepEqual(replay.team, team);
    });

    it('keeps the lobby music when nobody votes', async () => {
        const { host, roomId } = await hostRoom(relay);
        host.send({ type: 'set_lobby_music', theme: 'cinematic' });
        await joinRoom(relay, roomId);
        host.send({ type: 'lock_music_vote' });
        const { locked, winner } = await host.next('music_vote_update');
        assert.equal(locked, true);
        assert.equal(winner, 'cinematic');
    });

    it('plays no music when the vote is a tie', async () => {
        const { host, roomId } = await hostRoom(relay);
        host.send({ type: 'set_lobby_music', theme: 'cinematic' });
        for (const choice of ['arcade', 'lofi'] as const) {
            const { player } = await joinRoom(relay, roomId);
            player.send({ type: 'cast_music_vote', choice });
            await host.next('music_vote_update');
        }
        host.send({ type: 'lock_music_vote' });
        assert.equal((await host.next('music_vote_update')).winner, 'none');
    });
});

describe('relay server lifetime', { concurrency: true }, () => {
    it('tells everyone when a room expires: host, players and those at the door', async (t) => {
        const relay = await startRelay(0, { ROOM_MAX_AGE_MS: '1200' });
        t.after(() => stopRelay(relay));
        const { host, roomId } = await hostRoom(relay);
        const { player } = await joinRoom(relay, roomId);
        host.send({ type: 'set_room_lock', locked: true });
        await host.next('room_lock');
        const knocking = await RelayClient.connect(relay);
        knocking.send({ type: 'join', roomCode: roomId, playerName: 'Neu' });
        await knocking.next('join_pending');
        for (const client of [host, player, knocking]) await client.next('quiz_terminated');
    });

    it('says goodbye on SIGTERM and ends without an error', async (t) => {
        const relay = await startRelay();
        t.after(() => stopRelay(relay));
        const { host } = await hostRoom(relay);
        await stopRelay(relay, 'SIGTERM');
        assert.equal(relay.process.exitCode, 0);
        await host.next('server_restarting');
    });
});
