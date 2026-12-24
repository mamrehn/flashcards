/** The side of the students: join, vote, see the result. */
import type {
    ClientMessage,
    ErrorMessage,
    JoinedMessage,
    QuestionMessage,
    ResultMessage,
    ServerMessage,
} from '../../../server/src/protocol.ts';
import { LiveConnection } from '../../live/live-connection.ts';
import { isFatalJoinError, RoomReturn } from '../../live/room-return.ts';
import type { LiveSession } from '../../live/session-store.ts';
import { showView } from '../../live/views.ts';
import { byId, isHidden } from '../../shared/dom.ts';
import { showMessage } from '../../shared/toast.ts';
import { decodeMeta } from '../poll-meta.ts';
import { withRanks } from '../ranking.ts';
import { fillResultList } from '../result-list.ts';
import { activeSession } from '../session.ts';
import { showPlayerStep } from '../steps.ts';
import { Ballot } from './ballot.ts';
import { JoinForm, type JoinRequest } from './join-form.ts';
import { type AnsweredQuestion, forgetBallot, keepBallot, loadKeptBallot } from './kept-ballot.ts';
import { showOwnVote } from './own-vote.ts';
import { VoteView } from './vote-view.ts';

const elements = {
    greeting: byId('player-name-display', HTMLElement),
    status: byId('player-waiting-status', HTMLElement),
    voteStep: byId('player-vote', HTMLElement),
    submittedVote: byId('submitted-picks-echo', HTMLDetailsElement),
    resultQuestion: byId('player-reveal-question', HTMLElement),
    result: byId('player-podium-list', HTMLElement),
    ownVote: byId('player-picks-echo', HTMLDetailsElement),
};

/** Time is almost up on arrival: the bar still appears before it ends. */
const MIN_SECONDS = 0.1;

interface Seat {
    readonly roomId: string;
    readonly name: string;
    /** Missing until the relay has let us in for the first time. */
    readonly sessionId?: string;
}

function joinMessage({ roomId, name, sessionId }: Seat): ClientMessage {
    return {
        type: 'join',
        roomCode: roomId,
        playerName: name,
        ...(sessionId === undefined ? {} : { sessionId }),
    };
}

/** In a room the way back to the start page is hidden: it is too easily tapped. */
function setInRoom(isInRoom: boolean): void {
    document.body.classList.toggle('player-in-game', isInRoom);
}

export class PollPlayer {
    readonly #onLeave: () => void;
    readonly #joinForm = new JoinForm((request) => this.#join(request));
    readonly #voteView = new VoteView(
        () => {
            this.#submitVote();
        },
        (ballot) => {
            this.#keep(ballot);
        }
    );
    readonly #connection = new LiveConnection({
        greeting: () => this.#seat && joinMessage(this.#seat),
        onMessage: (message) => {
            this.#onMessage(message);
        },
        onRetry: showMessage,
        onReplaced: () => {
            elements.status.textContent = 'Du bist jetzt in einem anderen Fenster verbunden.';
            showMessage('Du bist jetzt in einem anderen Fenster verbunden.');
        },
        onGiveUp: () => {
            showMessage('Verbindung zur Umfrage verloren. Bitte lade die Seite neu.', 'error');
        },
    });
    readonly #roomReturn = new RoomReturn();
    #seat: Seat | null = null;
    #ballot: Ballot | null = null;

    /** @param onLeave - after the room is gone */
    constructor(onLeave: () => void) {
        this.#onLeave = onLeave;
    }

    /** @param roomId - from the address of an invitation, or '' */
    openForm(roomId: string): void {
        showView('player-view');
        showPlayerStep('join-form');
        this.#joinForm.open(roomId);
    }

    /** Back to the seat of an earlier visit. */
    resume({ roomId, sessionId, name }: LiveSession): void {
        this.#seat = { roomId, sessionId, name: name ?? 'Gast' };
        showView('player-view');
        showPlayerStep('player-waiting');
        elements.greeting.textContent = `Gleich bist du wieder drin, ${this.#seat.name}.`;
        elements.status.textContent = 'Verbindung wird aufgebaut …';
        setInRoom(true);
        this.#connection.resume();
    }

    async #join(request: JoinRequest): Promise<void> {
        if (this.#connection.isOpen) return;
        this.#seat = request;
        const isOpen = await this.#connection.open(joinMessage(request));
        if (!isOpen) showMessage('Server nicht erreichbar.', 'error');
    }

    #onMessage(message: ServerMessage): void {
        switch (message.type) {
            case 'joined': {
                this.#onJoined(message);
                break;
            }
            case 'join_pending': {
                this.#onKnocked();
                break;
            }
            case 'question': {
                this.#onQuestion(message);
                break;
            }
            case 'option_appended': {
                this.#ballot?.addOption(message.option);
                if (!isHidden(elements.voteStep)) this.#voteView.update();
                break;
            }
            case 'result': {
                this.#onResult(message);
                break;
            }
            case 'name_changed': {
                this.#onNameChanged(message.name);
                break;
            }
            case 'server_restarting': {
                elements.status.textContent = 'Server startet neu – gleich geht es weiter …';
                break;
            }
            case 'quiz_terminated': {
                showMessage('Die Umfrage ist zu Ende.');
                this.#leave();
                break;
            }
            case 'error': {
                this.#onError(message);
                break;
            }
            // Music, avatars and topics belong to the quiz.
            default: {
                break;
            }
        }
    }

    #onJoined({ sessionId, playerName, isReconnect }: JoinedMessage): void {
        if (!this.#seat) return;
        this.#connection.confirm();
        this.#roomReturn.reset();
        this.#takeSeat({ ...this.#seat, sessionId, name: playerName });
        showPlayerStep('player-waiting');
        elements.status.textContent = isReconnect
            ? 'Wieder verbunden. Gleich kommt die nächste Frage.'
            : 'Gleich kommt die erste Frage.';
        setInRoom(true);
    }

    #takeSeat(seat: Required<Seat>): void {
        this.#seat = seat;
        activeSession.save({ role: 'player', ...seat });
        elements.greeting.textContent = `Du bist drin, ${seat.name}!`;
    }

    /** The room is locked: wait at the door until the host decides. */
    #onKnocked(): void {
        showPlayerStep('player-waiting');
        elements.greeting.textContent = `Du hast angeklopft, ${this.#seat?.name ?? ''}.`;
        elements.status.textContent =
            'Der Raum ist gesperrt. Warte, bis die Lehrkraft dich hereinlässt.';
        setInRoom(true);
    }

    #onNameChanged(name: string): void {
        const { roomId, sessionId } = this.#seat ?? {};
        if (roomId === undefined || sessionId === undefined) return;
        this.#takeSeat({ roomId, sessionId, name });
        showMessage(`Die Lehrkraft hat deinen Namen geändert: ${name}`);
    }

    /** Only a join that cannot work out ends the session. */
    #onError({ code, message }: ErrorMessage): void {
        if (code === 'ROOM_NOT_FOUND' && this.#waitForRoom()) return;
        if (isFatalJoinError(code)) {
            showMessage(message, 'error');
            this.#leave();
            return;
        }
        if (code === 'RATE_LIMITED' || code === 'ALREADY_JOINED') return;
        showMessage(message, 'error');
    }

    /**
     * Someone who had a seat keeps asking for a while: most likely the relay
     * was restarted, and the host has not restored the room yet.
     * @returns whether it is worth waiting
     */
    #waitForRoom(): boolean {
        if (this.#seat?.sessionId === undefined) return false;
        const isWaiting = this.#roomReturn.waitFor(() => {
            if (this.#seat) this.#connection.send(joinMessage(this.#seat));
        });
        if (isWaiting) {
            elements.status.textContent = 'Warte auf die Lehrkraft – Raum wird wiederhergestellt …';
        }
        return isWaiting;
    }

    #onQuestion({ question, options, anonymous, remaining, ...message }: QuestionMessage): void {
        const meta = decodeMeta(options[0]);
        if (!meta) {
            showMessage('Dieser Raum ist keine Umfrage. Bitte tritt über quiz.html bei.', 'error');
            return;
        }
        const ballot = new Ballot({
            question,
            meta,
            isSecret: anonymous,
            options: options.slice(1),
        });
        ballot.isSent = message.alreadySubmitted;
        const kept = this.#loadKept();
        if (kept && !kept.isDone && kept.question === question) ballot.restorePicks(kept.chosen);
        this.#ballot = ballot;
        this.#keep(ballot);
        if (ballot.isSent) {
            this.#showSubmitted(ballot);
            return;
        }
        showPlayerStep('player-vote');
        this.#voteView.show(ballot);
        const seconds = remaining === null ? 0 : Math.max(MIN_SECONDS, remaining);
        this.#voteView.startCountdown(seconds, () => {
            // What is chosen counts, also without the last tap.
            if (!ballot.isSent && ballot.picks.length > 0) this.#submitVote();
        });
    }

    #submitVote(): void {
        const ballot = this.#ballot;
        if (!ballot || ballot.isSent) return;
        const isSent = this.#connection.send({ type: 'submit_answer', answerData: ballot.picks });
        if (!isSent) {
            showMessage('Keine Verbindung. Versuche es erneut.', 'error');
            return;
        }
        ballot.isSent = true;
        this.#keep(ballot);
        this.#showSubmitted(ballot);
    }

    #showSubmitted(ballot: Ballot): void {
        this.#voteView.stopCountdown();
        showPlayerStep('player-submitted');
        showOwnVote(elements.submittedVote, ballot.chosen);
    }

    /** The relay sends the places without the question: after a reload this tab knows it. */
    #onResult({ leaderboard }: ResultMessage): void {
        this.#voteView.stopCountdown();
        showPlayerStep('player-reveal');
        const shown = this.#ballot ?? this.#loadKept();
        if (shown) this.#keep(shown, true);
        elements.resultQuestion.textContent = shown?.question ?? '';
        const entries = (leaderboard ?? []).map(({ name, score }) => ({
            label: name,
            points: score,
        }));
        fillResultList(elements.result, withRanks(entries), shown?.meta ?? {});
        showOwnVote(elements.ownVote, shown?.isSent ? shown.chosen : []);
    }

    #keep(ballot: AnsweredQuestion, isDone = false): void {
        if (this.#seat) keepBallot(this.#seat.roomId, ballot, isDone);
    }

    #loadKept(): ReturnType<typeof loadKeptBallot> {
        return this.#seat && loadKeptBallot(this.#seat.roomId);
    }

    #leave(): void {
        this.#voteView.stopCountdown();
        this.#roomReturn.reset();
        this.#connection.close();
        this.#seat = null;
        this.#ballot = null;
        setInRoom(false);
        activeSession.clear();
        forgetBallot();
        showView('role-selection');
        this.#onLeave();
    }
}
