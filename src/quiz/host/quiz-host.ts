/** The side of the teacher: loads the questions, opens the room, leads the quiz. */
import type { ErrorCode, HostReconnectedMessage } from '../../../server/src/protocol.ts';
import { JoinPanel } from '../../live/join-panel.ts';
import { LiveConnection } from '../../live/live-connection.ts';
import type { LiveSession } from '../../live/session-store.ts';
import { showView } from '../../live/views.ts';
import { uiConfirm } from '../../shared/dialog.ts';
import { byId, onClick } from '../../shared/dom.ts';
import { showMessage } from '../../shared/toast.ts';
import { useBoardTheme } from '../../theme/board.ts';
import { reloadForNewQuiz, reloadWithNotice } from '../after-reload.ts';
import { activeSession } from '../session.ts';
import { showAnswerCount } from './boards/question-board.ts';
import type { Game } from './game.ts';
import { Lobby } from './lobby.ts';
import { MusicPlayer } from './music/music-player.ts';
import { MusicVote } from './music-vote.ts';
import { Players } from './players.ts';
import { randomPlayerName } from './random-names.ts';
import { Rounds } from './rounds.ts';
import { isScreenShown, showScreen } from './screens.ts';
import { Setup } from './setup/setup.ts';

const newQuizButton = byId('new-quiz-btn', HTMLButtonElement);

/** The page does not go away before the room is closed, but it does not wait forever. */
const MAX_GOODBYE_MS = 1500;

const NOT_CONNECTED = 'Keine Verbindung zum Server.';

interface Room {
    readonly roomId: string;
    readonly sessionId: string;
}

export class QuizHost {
    readonly #onLeave: () => void;
    readonly #players = new Players();
    readonly #music = new MusicPlayer();
    readonly #joinPanel = new JoinPanel({
        parameter: 'host',
        shortAddress: 'bycs.link/karten',
    });
    readonly #setup = new Setup({
        onTopicsChange: () => this.#sendTopics(),
        onGame: (game) => void this.#openRoom(game),
    });
    readonly #lobby = new Lobby({
        onStart: () => this.#startGame(),
        onRename: (id) => this.#replaceName(id),
    });
    readonly #connection = new LiveConnection({
        greeting: () => this.#room && { type: 'reconnect_host', ...this.#room },
        on: {
            room_created: (room) => this.#onRoomCreated(room),
            host_reconnected: (message) => this.#onReconnected(message),
            room_not_found_try_restore: () => this.#restoreRoom(),
            player_joined: (player) => {
                this.#players.enter(player);
                this.#onPlayersChanged();
            },
            player_reconnected: (player) => {
                this.#players.enter(player);
                this.#rounds.onPlayerBack();
                this.#onPlayersChanged();
            },
            player_left: ({ sessionId }) => {
                this.#players.leave(sessionId);
                this.#rounds.onPlayerLeft();
                this.#onPlayersChanged();
            },
            player_renamed: ({ sessionId, name }) => {
                this.#players.change(sessionId, { name });
                this.#onPlayersChanged();
            },
            player_avatar: ({ sessionId, avatar }) => {
                this.#players.change(sessionId, { avatar });
                this.#onPlayersChanged();
            },
            player_answered: (answer) => {
                // Only polls are secret.
                if (!answer.anonymous) this.#rounds.takeAnswer(answer);
            },
            music_vote_update: (message) => this.#musicVote.update(message),
            server_restarting: () =>
                showMessage('Server startet neu – Verbindung wird wiederhergestellt …'),
            quiz_terminated: () => this.#onRoomExpired(),
            error: ({ code, message }) => this.#onError(code, message),
        },
        onRetry: showMessage,
        onReplaced: () => {
            this.#music.stop();
            showMessage('Dieses Quiz wird jetzt in einem anderen Fenster gehostet.');
        },
        onGiveUp: () =>
            showMessage('Verbindung zum Server verloren. Bitte lade die Seite neu.', 'error'),
    });
    readonly #musicVote = new MusicVote(this.#music, (message) => this.#connection.send(message));
    readonly #rounds = new Rounds({
        players: this.#players,
        music: this.#music,
        send: (message) => this.#connection.send(message),
    });
    #room: Room | null = null;
    #game: Game | null = null;
    /** After a reload, until the relay has let us back into the room. */
    #isResuming = false;

    /** @param onLeave - after the room is gone */
    constructor(onLeave: () => void) {
        this.#onLeave = onLeave;
        onClick(newQuizButton, () => this.#startOver());
    }

    /** Prepares a new quiz. */
    open(): void {
        useBoardTheme();
        showView('host-view');
        showScreen('host-setup');
        this.#music.preload();
        this.#setup.open();
        this.#onPlayersChanged();
    }

    /** Goes back into the room of an earlier visit. */
    async resume({ roomId, sessionId }: LiveSession): Promise<void> {
        this.open();
        this.#room = { roomId, sessionId };
        this.#isResuming = true;
        const isOpen = await this.#connection.open({ type: 'reconnect_host', roomId, sessionId });
        if (isOpen) return;
        // The session is kept: the button for another try is still there.
        this.#backToStart('Server nicht erreichbar. Bitte versuche es erneut.');
    }

    async #openRoom(game: Game): Promise<void> {
        this.#game = game;
        // After a reload the class is still in the room, only the questions were lost.
        if (this.#room && this.#connection.isOpen) {
            this.#showWaitingRoom(this.#room);
            return;
        }
        const isOpen = await this.#connection.open({ type: 'create_room' });
        if (isOpen) return;
        showMessage('Server nicht erreichbar. Bitte versuche es später erneut.', 'error');
    }

    #onRoomCreated({ roomId, sessionId }: Room): void {
        this.#connection.confirm();
        this.#room = { roomId, sessionId };
        activeSession.save({ role: 'host', roomId, sessionId, name: null });
        this.#showWaitingRoom(this.#room);
    }

    #showWaitingRoom({ roomId }: Pick<Room, 'roomId'>): void {
        showScreen('qr-container');
        this.#joinPanel.show(roomId);
        this.#musicVote.open();
        this.#sendTopics();
    }

    /** Catches up on everything that happened while this side was away. */
    #onReconnected(message: HostReconnectedMessage): void {
        this.#connection.confirm();
        if (this.#isResuming) {
            this.#isResuming = false;
            this.#showWaitingRoom(message);
        }
        this.#players.catchUp(message.players, this.#rounds.isAsking);
        this.#musicVote.catchUp(message);
        // A restored room does not know them any more.
        this.#sendTopics();
        this.#onPlayersChanged();
        if (!this.#game && !this.#setup.hasQuestions) {
            showMessage(
                'Beim Neuladen sind die Fragen verloren gegangen. Bitte wähle das Deck noch einmal.'
            );
            showScreen('host-setup');
        }
        this.#rounds.catchUp(message.isRestored === true);
    }

    /**
     * The relay has lost the room: everybody finds back into one with the same
     * code. After a reload there is nothing to restore it from.
     */
    #restoreRoom(): void {
        if (this.#isResuming) {
            this.#abandonRoom('Der Raum ist abgelaufen. Bitte starte ein neues Quiz.');
            return;
        }
        if (!this.#room) return;
        this.#connection.send({
            type: 'restore_room',
            ...this.#room,
            ...this.#rounds.restoredGame,
            players: this.#players.all.map(({ id, name, avatar, score, place, answer }) => ({
                id,
                name,
                avatar,
                score,
                place,
                hasAnswered: this.#rounds.isAsking && answer !== null,
            })),
        });
    }

    #onError(code: ErrorCode, message: string): void {
        const isRoomGone = code === 'INVALID_SESSION' || code === 'ROOM_NOT_FOUND';
        if (this.#isResuming && isRoomGone) this.#abandonRoom(message);
        else showMessage(message, 'error');
    }

    #abandonRoom(reason: string): void {
        activeSession.clear();
        this.#backToStart(reason);
        this.#onLeave();
    }

    #backToStart(reason: string): void {
        this.#connection.close();
        this.#room = null;
        this.#isResuming = false;
        showMessage(reason, 'error');
        showView('role-selection');
    }

    /** The relay closes a room after two hours. */
    #onRoomExpired(): void {
        this.#connection.close();
        this.#room = null;
        this.#music.stop();
        activeSession.clear();
        // The last boards stay as long as they are needed.
        if (isScreenShown('host-results') || isScreenShown('host-topics')) return;
        reloadWithNotice('Das Quiz ist beendet: Ein Raum bleibt höchstens zwei Stunden offen.');
    }

    #onPlayersChanged(): void {
        this.#lobby.show(this.#players.all, !this.#rounds.hasStarted);
        showAnswerCount(this.#players);
    }

    #sendTopics(): void {
        this.#connection.send({ type: 'set_categories', categories: this.#setup.topics });
    }

    async #startGame(): Promise<void> {
        const game = this.#game;
        if (!game) return;
        if (this.#players.connected.length === 0) {
            showMessage(
                'Alle Spieler sind aktuell offline. Bitte warte, bis mindestens ein Spieler wieder verbunden ist.'
            );
            return;
        }
        await this.#musicVote.close();
        this.#rounds.start(game);
        this.#onPlayersChanged();
    }

    /** For a name that has no place on the board. The player cannot change it back. */
    async #replaceName(id: string): Promise<void> {
        const player = this.#players.find(id);
        if (!player) return;
        const isSure = await uiConfirm(
            `„${player.name}“ durch einen Zufallsnamen ersetzen?\n\nDer Name kann danach nicht mehr zurückgeändert werden.`,
            { confirmText: 'Ersetzen' }
        );
        if (!isSure) return;
        const name = randomPlayerName(new Set(this.#players.all.map((other) => other.name)));
        const isSent = this.#connection.send({ type: 'rename_player', sessionId: id, name });
        if (!isSent) showMessage(NOT_CONNECTED, 'error');
    }

    /** Closes the room and begins with an empty page. */
    async #startOver(): Promise<void> {
        newQuizButton.disabled = true;
        this.#music.stop();
        activeSession.clear();
        const goodbye = this.#connection.closeWith({ type: 'terminate' });
        const limit = new Promise((resolve) => {
            setTimeout(resolve, MAX_GOODBYE_MS);
        });
        // Whatever happens to the last word: the relay closes empty rooms itself.
        await Promise.allSettled([Promise.race([goodbye, limit])]);
        reloadForNewQuiz();
    }
}
