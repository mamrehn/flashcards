/** The side of the teacher: opens the room, asks the questions, shows the results. */
import type {
    ErrorCode,
    HostReconnectedMessage,
    SendResultsMessage,
    ServerMessage,
} from '../../../server/src/protocol.ts';
import { JoinPanel } from '../../live/join-panel.ts';
import { LiveConnection } from '../../live/live-connection.ts';
import type { LiveSession } from '../../live/session-store.ts';
import { showView } from '../../live/views.ts';
import { uiConfirm, uiPrompt } from '../../shared/dialog.ts';
import { byId, onClick } from '../../shared/dom.ts';
import { sanitizePlayerName } from '../../shared/player-name.ts';
import { Timeout } from '../../shared/timeout.ts';
import { showMessage } from '../../shared/toast.ts';
import { useBoardTheme } from '../../theme/board.ts';
import { countBallots } from '../ranking.ts';
import { activeSession } from '../session.ts';
import { showHostStep } from '../steps.ts';
import { AppendQueue } from './append-queue.ts';
import { showResult, showTurnout, showVote, startCountdown, stopCountdown } from './board.ts';
import { Composer } from './composer.ts';
import { Door } from './door.ts';
import { GuestList } from './guest-list.ts';
import { Roster, type Voter } from './roster.ts';
import { Vote } from './vote.ts';

const buttons = {
    openComposer: byId('show-composer-btn', HTMLButtonElement),
    startVote: byId('start-vote-btn', HTMLButtonElement),
    backToLobby: byId('back-to-lobby-btn', HTMLButtonElement),
    endVote: byId('end-vote-btn', HTMLButtonElement),
    nextQuestion: byId('next-question-btn', HTMLButtonElement),
    endSession: byId('end-session-btn', HTMLButtonElement),
};

/** Someone who reloads the page finds the vote still open. */
const DISCONNECT_GRACE_MS = 10_000;
/** For votes of the last second: on a slow network the question came later, too. */
const LAST_VOTES_MS = 5000;
const MAX_NAME_LENGTH = 50;

const NOT_CONNECTED = 'Keine Verbindung zum Server.';
const RESULTS_LATER = 'Keine Verbindung — Ergebnisse folgen nach dem Wiederverbinden.';

/** The relay did not take the question itself. */
const QUESTION_REJECTIONS: ReadonlySet<ErrorCode> = new Set([
    'QUESTION_INVALID',
    'OPTIONS_LIMIT',
    'OPTION_INVALID',
]);

interface Room {
    readonly roomId: string;
    readonly sessionId: string;
}

export class PollHost {
    readonly #onLeave: () => void;
    readonly #roster = new Roster();
    readonly #composer = new Composer();
    readonly #joinPanel = new JoinPanel({
        parameter: 'room',
        shortAddress: 'bycs.link/wer-hat',
        formatCode: (roomId) => `${roomId.slice(0, 2)} ${roomId.slice(2, 4)}`,
    });
    readonly #door = new Door((decision) => {
        if (!this.#connection.send(decision)) showMessage(NOT_CONNECTED, 'error');
    });
    readonly #guestList = new GuestList((id) => void this.#rename(id));
    readonly #appendQueue = new AppendQueue((option) =>
        this.#connection.send({ type: 'append_option', option })
    );
    readonly #connection = new LiveConnection({
        greeting: () => this.#room && { type: 'reconnect_host', ...this.#room },
        onMessage: (message) => {
            this.#onMessage(message);
        },
        onRetry: showMessage,
        onReplaced: () => {
            showMessage('Diese Umfrage wird jetzt in einem anderen Fenster geleitet.');
        },
        onGiveUp: () => {
            showMessage('Verbindung zum Server verloren. Bitte lade die Seite neu.', 'error');
        },
        onLostWithoutSeat: () => {
            this.#leave();
            showMessage('Verbindung unterbrochen. Bitte starte die Umfrage noch einmal.', 'error');
        },
    });
    /** Ends the vote when all who are left have voted, but not at once. */
    readonly #disconnectGrace = new Timeout();
    readonly #lastVotes = new Timeout();
    #room: Room | null = null;
    #vote: Vote | null = null;
    /** Counted while the connection was gone. */
    #unsentResults: SendResultsMessage | null = null;

    /** @param onLeave - after the room is gone */
    constructor(onLeave: () => void) {
        this.#onLeave = onLeave;
        onClick(buttons.openComposer, () => {
            this.#openComposer();
        });
        onClick(buttons.startVote, () => {
            this.#startVote();
        });
        onClick(buttons.backToLobby, () => {
            showHostStep('host-lobby');
        });
        onClick(buttons.endVote, () => {
            this.#endVote();
        });
        onClick(buttons.nextQuestion, () => {
            this.#vote = null;
            this.#composer.clearQuestion();
            this.#openComposer();
        });
        onClick(buttons.endSession, () => this.#endSession());
    }

    /** Opens a new room. */
    async open(): Promise<void> {
        this.#showLobby();
        const isOpen = await this.#connection.open({ type: 'create_room' });
        if (isOpen) return;
        // The waiting room covers the header: there would be no way back.
        showView('role-selection');
        showMessage('Server nicht erreichbar. Bitte versuche es später erneut.', 'error');
    }

    /** Goes back into the room of an earlier visit. */
    resume({ roomId, sessionId }: LiveSession): void {
        this.#room = { roomId, sessionId };
        this.#showLobby();
        this.#connection.resume();
    }

    #showLobby(): void {
        useBoardTheme();
        showView('host-view');
        this.#door.reset();
        showHostStep('host-lobby');
    }

    // eslint-disable-next-line complexity -- one line per message, without any nesting
    #onMessage(message: ServerMessage): void {
        switch (message.type) {
            case 'room_created': {
                this.#onRoomCreated(message);
                break;
            }
            case 'host_reconnected': {
                this.#onReconnected(message);
                break;
            }
            case 'room_not_found_try_restore': {
                this.#restoreRoom();
                break;
            }
            case 'player_joined': {
                this.#onVoterIn(this.#roster.enter(message.sessionId, message.name));
                break;
            }
            case 'player_reconnected': {
                // They may be back on the ballot and about to vote.
                this.#disconnectGrace.cancel();
                this.#onVoterIn(this.#roster.enter(message.sessionId, message.name));
                break;
            }
            case 'player_left': {
                this.#onVoterLeft(message.sessionId);
                break;
            }
            case 'player_answered': {
                this.#onVoted(message.sessionId);
                break;
            }
            case 'ballots': {
                this.#onBallots(message.ballots);
                break;
            }
            case 'player_renamed': {
                this.#roster.rename(message.sessionId, message.name);
                this.#showGuests();
                break;
            }
            case 'room_lock': {
                this.#door.isLocked = message.locked;
                break;
            }
            case 'join_request': {
                this.#door.add(message);
                break;
            }
            case 'join_request_cancelled':
            case 'join_request_resolved': {
                this.#door.remove(message.requestId);
                break;
            }
            case 'server_restarting': {
                showMessage('Server startet neu – Verbindung wird wiederhergestellt …');
                break;
            }
            case 'quiz_terminated': {
                showMessage(
                    'Die Umfrage ist beendet: Ein Raum bleibt höchstens zwei Stunden offen.'
                );
                this.#leave();
                break;
            }
            case 'error': {
                this.#onError(message.code, message.message);
                break;
            }
            // Music, avatars and topics belong to the quiz.
            default: {
                break;
            }
        }
    }

    #onRoomCreated({ roomId, sessionId }: Room): void {
        this.#connection.confirm();
        this.#room = { roomId, sessionId };
        activeSession.save({ role: 'host', roomId, sessionId, name: null });
        this.#joinPanel.show(roomId);
        this.#showGuests();
    }

    /** Catches up on everything that happened while this side was away. */
    #onReconnected(message: HostReconnectedMessage): void {
        this.#connection.confirm();
        // Secret ballots are only on the relay: its restart loses them.
        if (message.isRestored && this.#vote && this.#vote.phase !== 'counted') {
            this.#abortVote();
            showMessage(
                'Die Abstimmung wurde durch einen Serverneustart unterbrochen. Bitte starte sie erneut.',
                'error'
            );
        }
        this.#roster.replaceBy(
            message.players.map(({ sessionId, name, isConnected }) => ({
                id: sessionId,
                name,
                isConnected,
            }))
        );
        this.#door.reset(message.locked, message.pendingJoins);
        if (this.#vote?.isOpen) {
            const voted = message.players.filter(({ hasAnswered }) => hasAnswered);
            for (const { sessionId } of voted) this.#vote.addVoteOf(sessionId);
            for (const voter of this.#roster.connected) this.#nominate(voter);
        }
        this.#joinPanel.show(message.roomId);
        this.#showGuests();
        this.#sendBacklog();
        this.#onTurnoutChanged();
        this.#endVoteWhenComplete();
    }

    /** The relay has lost the room: everybody finds back into one with the same code. */
    #restoreRoom(): void {
        if (!this.#room) return;
        this.#connection.send({
            type: 'restore_room',
            ...this.#room,
            players: this.#roster.all.map(({ id, name }) => ({ id, name, score: 0 })),
            locked: this.#door.isLocked,
        });
    }

    #sendBacklog(): void {
        if (this.#vote?.phase === 'collecting') this.#connection.send({ type: 'collect_ballots' });
        if (this.#unsentResults && this.#connection.send(this.#unsentResults)) {
            this.#unsentResults = null;
        }
        this.#appendQueue.flush();
    }

    #onError(code: ErrorCode, message: string): void {
        if (code === 'RATE_LIMITED') return;
        showMessage(message, 'error');
        if (!this.#room) {
            // Back to the start, not to a waiting room without a code.
            this.#leave();
            return;
        }
        // The board shows a vote that no phone will ever see. Any other error
        // says nothing about it.
        if (this.#vote?.isOpen && QUESTION_REJECTIONS.has(code)) this.#abortVote();
    }

    #showGuests(): void {
        this.#guestList.render(this.#roster);
        this.#door.freeSeats = this.#roster.disconnected;
    }

    #onVoterIn(voter: Voter): void {
        this.#nominate(voter);
        this.#showGuests();
        this.#onTurnoutChanged();
        this.#endVoteWhenComplete();
    }

    #onVoterLeft(id: string): void {
        this.#roster.leave(id);
        this.#showGuests();
        if (!this.#vote) return;
        this.#onTurnoutChanged();
        if (this.#disconnectGrace.isPending) return;
        this.#disconnectGrace.start(() => {
            this.#endVoteWhenComplete();
        }, DISCONNECT_GRACE_MS);
    }

    #onVoted(id: string): void {
        if (!this.#vote?.isOpen) return;
        this.#vote.addVoteOf(id);
        this.#onTurnoutChanged();
        // Someone has just dropped out and may be back in a moment.
        if (!this.#disconnectGrace.isPending) this.#endVoteWhenComplete();
    }

    /** Not while a vote is running: the names are on the ballot. */
    async #rename(id: string): Promise<void> {
        const voter = this.#roster.find(id);
        if (!voter) return;
        if (this.#vote?.isOpen) {
            showMessage('Während einer Abstimmung können Namen nicht geändert werden.');
            return;
        }
        const input = await uiPrompt(`Neuer Name für „${voter.name}“:`, voter.name, {
            confirmText: 'Umbenennen',
            maxLength: MAX_NAME_LENGTH,
        });
        if (input === null) return;
        const name = sanitizePlayerName(input);
        if (!name) {
            showMessage('Der Name muss Buchstaben oder Ziffern enthalten (keine Emojis).', 'error');
            return;
        }
        if (name === voter.name) return;
        const isSent = this.#connection.send({ type: 'rename_player', sessionId: id, name });
        if (!isSent) showMessage(NOT_CONNECTED, 'error');
    }

    #openComposer(): void {
        showHostStep('host-composer');
        this.#composer.open();
    }

    #startVote(): void {
        const present = this.#roster.connected;
        const draft = this.#composer.readDraft(present.length);
        if (!draft) return;
        // Not kept for later: a vote that starts by itself after a dropout
        // would run without anybody watching over it.
        if (!this.#connection.isOpen) {
            showMessage(
                'Keine Verbindung. Bitte nach dem Wiederverbinden erneut starten.',
                'error'
            );
            return;
        }
        const vote = new Vote(draft, present);
        this.#stopTimers();
        this.#vote = vote;
        this.#connection.send({
            type: 'start_question',
            question: vote.question,
            options: vote.sentOptions,
            index: 0,
            total: 1,
            duration: vote.duration,
            // The relay never tells anybody who voted for what.
            anonymous: true,
        });
        buttons.endVote.disabled = false;
        showHostStep('host-voting');
        showVote(vote, present);
        startCountdown(vote.duration, () => {
            this.#lastVotes.start(() => {
                this.#endVote();
            }, LAST_VOTES_MS);
        });
    }

    /** Puts a latecomer up for election, too, when the vote is about the people here. */
    #nominate(voter: Voter): void {
        const vote = this.#vote;
        if (!vote?.lacks(voter)) return;
        const label = vote.nominate(voter);
        if (label === null) {
            showMessage(
                `Maximale Anzahl Optionen erreicht — ${voter.name} wird in diesem Durchgang nicht zur Wahl gestellt.`
            );
            return;
        }
        this.#appendQueue.add(label);
        showVote(vote, this.#roster.connected);
    }

    #onTurnoutChanged(): void {
        if (this.#vote) showTurnout(this.#vote, this.#roster.connected);
    }

    #endVoteWhenComplete(): void {
        if (this.#vote?.isOpen && this.#vote.isComplete(this.#roster.connected)) this.#endVote();
    }

    /** Asks the relay for the ballots; the result follows when they are here. */
    #endVote(): void {
        if (!this.#vote?.isOpen) return;
        this.#vote.phase = 'collecting';
        this.#stopTimers();
        buttons.endVote.disabled = true;
        if (!this.#connection.send({ type: 'collect_ballots' })) showMessage(RESULTS_LATER);
    }

    #onBallots(ballots: readonly (readonly number[])[]): void {
        const vote = this.#vote;
        if (vote?.phase !== 'collecting') return;
        vote.phase = 'counted';
        buttons.endVote.disabled = false;
        const podium = countBallots(vote.options, ballots, vote.meta);
        this.#sendResults({
            type: 'send_results',
            correct: [],
            // The relay repeats it to everybody who comes back later.
            isFinal: true,
            leaderboard: podium.map(({ label, points }) => ({ name: label, score: points })),
        });
        showResult(vote, {
            podium,
            ballots: ballots.length,
            present: this.#roster.connected.length,
        });
        showHostStep('host-reveal');
    }

    #sendResults(results: SendResultsMessage): void {
        if (this.#connection.send(results)) return;
        this.#unsentResults = results;
        showMessage(RESULTS_LATER);
    }

    /** Gives the vote up without a result, back to the form. */
    #abortVote(): void {
        this.#stopTimers();
        this.#vote = null;
        showHostStep('host-composer');
    }

    #stopTimers(): void {
        stopCountdown();
        this.#lastVotes.cancel();
        this.#disconnectGrace.cancel();
        this.#appendQueue.clear();
    }

    async #endSession(): Promise<void> {
        const isSure = await uiConfirm('Umfrage beenden? Alle verlassen dann den Raum.', {
            confirmText: 'Beenden',
            danger: true,
        });
        if (!isSure) return;
        this.#connection.send({ type: 'terminate' });
        this.#leave();
    }

    #leave(): void {
        this.#stopTimers();
        this.#connection.close();
        this.#room = null;
        this.#vote = null;
        this.#unsentResults = null;
        this.#roster.clear();
        this.#composer.reset();
        this.#door.reset();
        activeSession.clear();
        showView('role-selection');
        this.#onLeave();
    }
}
