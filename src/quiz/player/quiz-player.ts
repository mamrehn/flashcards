/** The side of the students: join, answer, see the own result. */
import type {
    ClientMessage,
    ErrorMessage,
    JoinedMessage,
    QuestionMessage,
    ResultMessage,
} from '../../../server/src/protocol.ts';
import { LiveConnection } from '../../live/live-connection.ts';
import { isFatalJoinError, RoomReturn } from '../../live/room-return.ts';
import type { LiveSession } from '../../live/session-store.ts';
import { setInRoom, showView } from '../../live/views.ts';
import { byId, onClick } from '../../shared/dom.ts';
import { logger } from '../../shared/logger.ts';
import { showMessage } from '../../shared/toast.ts';
import { activeSession } from '../session.ts';
import { showBeforePodium, showFinalResult } from './final-view.ts';
import { History } from './history.ts';
import { JoinForm } from './join-form.ts';
import { ROUND_STATES } from './own-rounds.ts';
import { QuestionView } from './question-view.ts';
import { ResultView } from './result-view.ts';
import { showScreen } from './screens.ts';
import { loadSeat, saveSeat, type Seat } from './seats.ts';
import { verdictOn } from './verdict.ts';
import { WaitingRoom } from './waiting-room.ts';

const playAgainButton = byId('play-again-btn', HTMLButtonElement);

const ANSWER_NOT_SENT = 'Verbindung unterbrochen. Antwort konnte nicht gesendet werden.';

/** The question on the phone and what has become of the answer. */
interface AskedQuestion {
    readonly message: QuestionMessage;
    readonly sending: 'open' | 'sent' | 'sent-by-timer';
}

export class QuizPlayer {
    readonly #onLeave: () => void;
    readonly #joinForm = new JoinForm((seat) => this.#join(seat));
    readonly #waitingRoom = new WaitingRoom((message) => this.#connection.send(message));
    readonly #questionView = new QuestionView(() => this.#submit());
    readonly #resultView = new ResultView();
    readonly #history = new History();
    readonly #roomReturn = new RoomReturn();
    readonly #connection = new LiveConnection({
        greeting: () => this.#seat && this.#joinMessage(this.#seat),
        on: {
            joined: (message) => this.#onJoined(message),
            categories: ({ categories }) => this.#waitingRoom.showTopics(categories),
            music_vote_update: ({ locked }) => (this.#waitingRoom.isVoteOver = locked),
            question: (message) => this.#onQuestion(message),
            result: (message) => this.#onResult(message),
            reveal_final: () => this.#showFinal(true),
            name_changed: ({ name }) => this.#onNameChanged(name),
            server_restarting: () => {
                this.#waitingRoom.status = 'Server startet neu – gleich geht es weiter …';
            },
            quiz_terminated: () => {
                showMessage('Der Host hat das Quiz beendet.');
                this.#leave();
            },
            error: (message) => this.#onError(message),
        },
        onRetry: (notice) => {
            this.#waitingRoom.status = notice;
            showMessage(notice);
        },
        onReplaced: () => {
            const notice = 'Du spielst jetzt in einem anderen Fenster weiter.';
            this.#waitingRoom.status = notice;
            showMessage(notice);
        },
        onGiveUp: () => {
            showMessage('Verbindung zum Quiz-Raum verloren. Bitte lade die Seite neu.', 'error');
            this.#leaveRoom();
            showScreen('join-form');
        },
        pausesFirst: true,
    });
    #seat: Seat | null = null;
    #question: AskedQuestion | null = null;
    #score = 0;
    /** The last result: kept back until the podium is out, so no phone spoils it. */
    #final: ResultMessage | null = null;

    /** @param onLeave - after the room is gone */
    constructor(onLeave: () => void) {
        this.#onLeave = onLeave;
        onClick(playAgainButton, () => this.#leave());
    }

    /** @param roomId - from the address of an invitation, or '' */
    openForm(roomId: string): void {
        showView('player-view');
        showScreen('join-form');
        this.#joinForm.open(roomId);
    }

    /** Back to the seat of an earlier visit. */
    resume({ roomId, sessionId, name }: LiveSession): void {
        showView('player-view');
        this.#enter(loadSeat(roomId) ?? { roomId, sessionId, name: name ?? 'Spieler' });
    }

    /** Whoever had a seat in this room gets it back, under the name it has. */
    #join(request: Seat): void {
        const seat = loadSeat(request.roomId);
        if (seat && seat.name !== request.name) {
            showMessage(`Du bist bereits als "${seat.name}" in diesem Raum angemeldet.`);
        }
        this.#enter(seat ?? request);
    }

    #enter(seat: Seat): void {
        this.#seat = seat;
        this.#waitingRoom.status = 'Verbindung wird aufgebaut …';
        showScreen('waiting-room');
        setInRoom(true);
        this.#connection.resume();
    }

    #joinMessage({ roomId, name, sessionId }: Seat): ClientMessage {
        return {
            type: 'join',
            roomCode: roomId,
            playerName: name,
            avatar: this.#waitingRoom.avatar,
            ...(sessionId !== undefined && { sessionId }),
        };
    }

    #onJoined(message: JoinedMessage): void {
        if (!this.#seat) return;
        const { roomId } = this.#seat;
        this.#connection.confirm();
        this.#roomReturn.reset();
        this.#takeSeat({ roomId, sessionId: message.sessionId, name: message.playerName });
        this.#history.open(roomId);
        this.#score = message.score;
        this.#waitingRoom.avatar = message.avatar;
        this.#waitingRoom.showTopics(message.categories);
        this.#waitingRoom.isVoteOver = message.musicLocked;
        this.#waitingRoom.isGameRunning = message.phase !== 'lobby';
        if (message.phase === 'lobby') {
            this.#waitingRoom.status = 'Bau deine Figur, bis es losgeht.';
        } else if (message.phase === 'result') {
            this.#waitingRoom.status = 'Das Quiz läuft. Gleich kommt die nächste Frage.';
            showScreen('waiting-room');
        } else {
            // The question or the last result comes right after this.
            this.#waitingRoom.status = 'Du bist wieder dabei.';
        }
    }

    #takeSeat(seat: Required<Seat>): void {
        this.#seat = seat;
        saveSeat(seat);
        activeSession.save({ role: 'player', ...seat });
        this.#waitingRoom.greet(seat.name);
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
        } else if (code !== 'RATE_LIMITED' && code !== 'ALREADY_JOINED') {
            showMessage(message, 'error');
        }
    }

    /**
     * Someone who had a seat keeps asking for a while: most likely the relay
     * was restarted, and the host has not restored the room yet.
     * @returns whether it is worth waiting
     */
    #waitForRoom(): boolean {
        if (this.#seat?.sessionId === undefined) return false;
        const isWaiting = this.#roomReturn.waitFor(() => {
            if (this.#seat) this.#connection.send(this.#joinMessage(this.#seat));
        });
        if (isWaiting) {
            this.#waitingRoom.status = 'Warte auf den Host – Raum wird wiederhergestellt …';
        }
        return isWaiting;
    }

    #onQuestion(message: QuestionMessage): void {
        // Sent again after a lost connection: the phone still shows it.
        const isSameRound = this.#question?.message.index === message.index;
        this.#question = { message, sending: message.alreadySubmitted ? 'sent' : 'open' };
        this.#resultView.clear();
        this.#questionView.show(message);
        showScreen('player-question');
        if (message.alreadySubmitted) {
            // Back after a dropout, with the answer already in.
            this.#questionView.lock(true);
            return;
        }
        const seconds = message.remaining ?? message.duration;
        // A host that lost its connection sends only the time left as `duration`:
        // then the phone itself knows how much is behind it.
        const secondsGone = Math.max(
            message.duration - seconds,
            isSameRound ? this.#questionView.secondsGone : 0
        );
        this.#questionView.startCountdown(seconds, secondsGone, () => {
            this.#onTimeUp();
        });
    }

    /** @returns whether the answer went out */
    #send(sending: 'sent' | 'sent-by-timer'): boolean {
        const { answer } = this.#questionView;
        const isSent = this.#connection.send({ type: 'submit_answer', answerData: answer });
        if (isSent && this.#question) this.#question = { ...this.#question, sending };
        else showMessage(ANSWER_NOT_SENT, 'error');
        return isSent;
    }

    #submit(): void {
        // Locked only once it is out: otherwise nobody could try again.
        if (this.#question?.sending === 'open' && this.#send('sent')) this.#questionView.lock(true);
    }

    /** What is chosen counts, also without the last tap. */
    #onTimeUp(): void {
        const hasAnswer = this.#questionView.answer.length > 0;
        this.#questionView.lock(this.#send(hasAnswer ? 'sent-by-timer' : 'sent'));
    }

    #onResult(message: ResultMessage): void {
        const { questionIndex, isReplay, isFinal, revealed } = message;
        const question = this.#question;
        if (isReplay) {
            this.#score = message.playerScore;
            this.#final = message;
            this.#showFinal(revealed === true);
            return;
        }
        if (question && questionIndex !== question.message.index) {
            logger.log(`Result of question ${questionIndex} came too late`);
            return;
        }
        if (isFinal) this.#final = message;
        if (question) this.#showResult(question, message);
        this.#score = message.playerScore;
    }

    #showResult({ message: question, sending }: AskedQuestion, result: ResultMessage): void {
        const { answer } = this.#questionView;
        const { matching = null, index, categories: topics = [] } = question;
        const verdict = verdictOn({ correct: result.correct, matching }, answer);
        this.#questionView.stop();
        this.#history.add({ index, topics, state: ROUND_STATES[verdict] });
        this.#resultView.show({
            question,
            result,
            answer,
            verdict,
            wasSentByTimer: sending === 'sent-by-timer',
            gained: result.playerScore - this.#score,
            score: result.playerScore,
            rounds: this.#history.rounds,
            avatar: this.#waitingRoom.avatar,
        });
        showScreen('player-result');
    }

    /** @param isRevealed - the podium is out, so the own place is no secret any more */
    #showFinal(isRevealed: boolean): void {
        const result = this.#final;
        if (!result) return;
        const { avatar } = this.#waitingRoom;
        if (isRevealed) {
            showFinalResult(avatar, { result, score: this.#score, rounds: this.#history.rounds });
        } else {
            showBeforePodium(avatar);
        }
        showScreen('player-final-result');
    }

    /** Back to the first screen of the page. */
    #leave(): void {
        this.#leaveRoom();
        showView('role-selection');
        this.#onLeave();
    }

    #leaveRoom(): void {
        this.#connection.close();
        this.#roomReturn.reset();
        this.#seat = null;
        this.#question = null;
        this.#final = null;
        this.#score = 0;
        this.#history.clear();
        this.#questionView.clear();
        this.#resultView.clear();
        this.#waitingRoom.reset();
        this.#joinForm.open('');
        setInRoom(false);
        activeSession.clear();
    }
}
