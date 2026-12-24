/** A running vote: on the board, on the phone, and who is there. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { layoutOptions } from '../../../src/poll/host/options-layout.ts';
import { Roster, type Voter } from '../../../src/poll/host/roster.ts';
import { MAX_OPTIONS, type PollDraft, Vote } from '../../../src/poll/host/vote.ts';
import { Ballot } from '../../../src/poll/player/ballot.ts';
import type { PollMeta } from '../../../src/poll/poll-meta.ts';

const ELECTION: PollMeta = { picksPerVoter: 1, revealCount: 1, source: 'players' };
const DRAFT: PollDraft = {
    question: 'Wer vertritt die Klasse?',
    meta: ELECTION,
    answers: [],
    duration: 0,
};

const voter = (id: string, name = id): Voter => ({ id, name, isConnected: true });
const [ada, ben, cleo] = [voter('1', 'Ada'), voter('2', 'Ben'), voter('3', 'Cleo')];

const ballotWith = (picksPerVoter: number, options = ['Ada', 'Ben', 'Cleo']): Ballot => {
    const meta = { ...ELECTION, picksPerVoter };
    return new Ballot({ question: DRAFT.question, meta, isSecret: true, options });
};

const roomWith = (...voters: Voter[]): Roster => {
    const roster = new Roster();
    for (const { id, name } of voters) roster.enter(id, name);
    return roster;
};

const names = (count: number, length = 8): string[] =>
    Array.from({ length: count }, () => 'x'.repeat(length));

describe('the vote on the board', () => {
    test('people with the same name can be told apart', () => {
        const people = [ada, voter('2', 'Ada'), voter('3', 'Ada'), voter('4', ' ')];
        assert.deepEqual(new Vote(DRAFT, people).options, ['Ada', 'Ada (2)', 'Ada (3)', 'Gast']);
    });

    test('a latecomer is put up at the end, so the ballots so far stay valid', () => {
        const vote = new Vote(DRAFT, [ben, cleo]);
        assert.equal(vote.lacks(ada), true);
        assert.equal(vote.nominate(ada), 'Ada');
        assert.deepEqual(vote.options, ['Ben', 'Cleo', 'Ada']);
        assert.equal(vote.lacks(ada), false);
    });

    test('nobody is put up once it is closed, or when answers were typed', () => {
        const closed = new Vote(DRAFT, [ben]);
        closed.phase = 'collecting';
        assert.equal(closed.lacks(ada), false);
        const meta = { ...ELECTION, source: 'fixed' } as const;
        const typed = new Vote({ ...DRAFT, meta, answers: ['Zoo', 'Kino'] }, [ben]);
        assert.equal(typed.lacks(ada), false);
        assert.deepEqual(typed.options, ['Zoo', 'Kino']);
    });

    test('there is an end to the list', () => {
        const people = Array.from({ length: MAX_OPTIONS + 1 }, (_, index) => voter(String(index)));
        const vote = new Vote(DRAFT, people);
        assert.equal(vote.options.length, MAX_OPTIONS);
        assert.equal(vote.nominate(ada), null);
    });

    test('is complete when everybody who is present has voted', () => {
        const vote = new Vote(DRAFT, [ada, ben]);
        assert.equal(vote.isComplete([]), false);
        vote.addVoteOf(ada.id);
        assert.equal(vote.isComplete([ada, ben]), false);
        assert.equal(vote.isComplete([ada]), true);
    });

    test('who voted and left still counts, and nobody counts twice', () => {
        const vote = new Vote(DRAFT, [ada, ben]);
        vote.addVoteOf(ada.id);
        vote.addVoteOf(ada.id);
        assert.equal(vote.votes, 1);
        assert.equal(vote.countInvolved([ben, cleo]), 3);
    });
});

describe('the ballot on the phone', () => {
    test('with one vote the last tap counts', () => {
        const ballot = ballotWith(1);
        ballot.toggle(1);
        ballot.toggle(3);
        assert.deepEqual(ballot.chosen, [{ index: 3, label: 'Cleo' }]);
        ballot.toggle(3);
        assert.deepEqual(ballot.picks, []);
    });

    test('with several the order counts, and the others move up', () => {
        const ballot = ballotWith(3);
        for (const index of [2, 1, 3, 2]) ballot.toggle(index);
        assert.deepEqual(ballot.picks, [1, 3]);
    });

    test('nobody has to choose more than there is', () => {
        assert.equal(ballotWith(5, ['Ada', 'Ben']).maxPicks, 2);
    });

    test('a choice comes back after a reload, but never for somebody else', () => {
        const before = ballotWith(1);
        before.toggle(2);
        const same = ballotWith(1);
        same.addOption('Dan');
        same.restorePicks(before.chosen);
        assert.deepEqual(same.picks, [2]);
        const others = ballotWith(1, ['Ada', 'Cleo']);
        others.restorePicks(before.chosen);
        assert.deepEqual(others.picks, []);
    });
});

describe('who is in the room', () => {
    test('who drops out keeps the seat and the name', () => {
        const roster = roomWith(ada, ben);
        roster.leave(ada.id);
        assert.deepEqual(roster.connected, [ben]);
        assert.deepEqual(roster.disconnected, [{ ...ada, isConnected: false }]);
        assert.deepEqual(roster.enter(ada.id, ''), ada);
        assert.deepEqual(roster.all, [ada, ben]);
    });

    test('after a break the list of the relay counts', () => {
        const roster = roomWith(ada, ben);
        roster.replaceBy([{ ...cleo, isConnected: false }, ben]);
        assert.deepEqual(roster.all, [ben, { ...cleo, isConnected: false }]);
    });

    test('the same name in another spelling is noticed', () => {
        const roster = roomWith(ada, ben, voter('4', ' ADA '));
        assert.deepEqual([...roster.duplicateNames()], ['ada']);
    });
});

describe('the options on the board', () => {
    test('are as large as the space allows', () => {
        const [few, many] = [layoutOptions(names(3), 'short'), layoutOptions(names(30), 'short')];
        assert.ok(few.size > many.size);
        assert.ok(many.columns > few.columns);
        assert.equal(many.isScrolling, false);
    });

    test('rather scroll than get too small for the back row', () => {
        assert.deepEqual(layoutOptions(names(200), 'long'), {
            columns: 5,
            size: 30,
            isScrolling: true,
        });
    });

    test('sentences get one or two columns', () => {
        assert.equal(layoutOptions(names(4, 60), 'short').columns, 1);
        assert.equal(layoutOptions(names(8, 60), 'short').columns, 2);
    });
});
