/**
 * Leads the class through the questions: topic screen, question, solution,
 * standings, and in the end the podium.
 */
import type {
    ClientMessage,
    OpenAnswerMessage,
    RestoreRoomMessage,
    SendResultsMessage,
    StartQuestionMessage,
} from '../../../server/src/protocol.ts';
import { byId, onClick, setHidden } from '../../shared/dom.ts';
import { Timeout } from '../../shared/timeout.ts';
import { showMessage } from '../../shared/toast.ts';
import { showPodium } from './boards/podium.ts';
import {
    boardCountdown,
    showAnswerCount,
    showQuestion,
    showSolution,
} from './boards/question-board.ts';
import { showStandings } from './boards/standings.ts';
import { lowerTopicScreen, raiseTopicScreen } from './boards/topic-screen.ts';
import { showTopics } from './boards/topics-board.ts';
import type { Game } from './game.ts';
import { questionMessage } from './live-question.ts';
import type { MusicPlayer } from './music/music-player.ts';
import type { Players } from './players.ts';

const buttons = {
    standings: byId('show-standings-btn', HTMLButtonElement),
    next: byId('show-next-btn', HTMLButtonElement),
    last: byId('show-last-btn', HTMLButtonElement),
    results: byId('show-results-btn', HTMLButtonElement),
    topics: byId('show-topics-btn', HTMLButtonElement),
    newQuiz: byId('new-quiz-btn', HTMLButtonElement),
};

/** The phones send what is chosen when the time is up: that needs a moment. */
const LAST_ANSWERS_MS = 2000;
/** Someone who reloads the page finds the question still open. */
const DISCONNECT_GRACE_MS = 10_000;

interface RoundsOptions {
    readonly players: Players;
    readonly music: MusicPlayer;
    /** @returns whether the message went out */
    readonly send: (message: ClientMessage) => boolean;
}

/** `announced`: the topic screen covers the board, nobody has seen the question yet. */
type Stage = 'waiting' | 'announced' | 'asking' | 'answered' | 'finished';

/** What a restored room has to know about the game. */
type RestoredGame = Omit<RestoreRoomMessage, 'type' | 'roomId' | 'sessionId' | 'players'>;

/** Nothing to press while the next screen is on its way. */
function hideButtons(): void {
    for (const button of [buttons.standings, buttons.next, buttons.last, buttons.results]) {
        setHidden(button, true);
    }
}

function offer(button: HTMLButtonElement): void {
    setHidden(button, false);
    button.focus({ preventScroll: true });
}

export class Rounds {
    readonly #players: Players;
    readonly #music: MusicPlayer;
    readonly #send: RoundsOptions['send'];
    readonly #lastAnswers = new Timeout();
    readonly #disconnectGrace = new Timeout();
    #game: Game | null = null;
    #stage: Stage = 'waiting';
    /** When the class saw the question, in ms. */
    #askedAt = 0;
    /**
     * Seconds that had passed when the question was sent again: the relay
     * measures the answers from there.
     */
    #secondsBefore = 0;
    /** The relay has not got the question, the line was down. */
    #isQuestionUnsent = false;
    #unsentResults: SendResultsMessage | null = null;
    #isRevealUnsent = false;

    constructor({ players, music, send }: RoundsOptions) {
        this.#players = players;
        this.#music = music;
        this.#send = send;
        onClick(buttons.standings, () => this.#withGame((game) => this.#showStandings(game)));
        onClick(buttons.next, () =>
            this.#withGame((game) => {
                game.next();
                this.#announce(game);
            })
        );
        onClick(buttons.last, () =>
            this.#withGame((game) => {
                game.skipToLast();
                this.#announce(game);
            })
        );
        onClick(buttons.results, () => this.#withGame((game) => this.#showResults(game)));
        onClick(buttons.topics, () => this.#withGame(showTopics));
    }

    /** From the first question on. */
    get hasStarted(): boolean {
        return this.#stage !== 'waiting';
    }

    /** Whether the answers of the relay belong to the question on the board. */
    get isAsking(): boolean {
        return this.#stage === 'asking';
    }

    get restoredGame(): RestoredGame {
        const game = this.#game;
        const isOver =
            this.#stage === 'finished' || (this.#stage === 'answered' && game?.isLastRound);
        if (!game || !isOver) {
            // A running question is asked again right after the room is back.
            return { phase: this.hasStarted ? 'result' : 'lobby', questionIndex: game?.index ?? 0 };
        }
        return {
            phase: 'final',
            questionIndex: game.index,
            correct: game.question.correct,
            team: game.team,
            finalRevealed: this.#stage === 'finished',
        };
    }

    start(game: Game): void {
        if (this.hasStarted) return;
        this.#game = game;
        this.#announce(game);
    }

    takeAnswer({ sessionId, answerData, elapsedMs }: OpenAnswerMessage): void {
        if (!this.isAsking) return;
        const seconds =
            elapsedMs === null ? this.#secondsSinceAsked : this.#secondsBefore + elapsedMs / 1000;
        this.#players.takeAnswer(sessionId, answerData, seconds);
        showAnswerCount(this.#players);
        // Someone has just dropped out and may be back in a moment.
        if (!this.#disconnectGrace.isPending) this.#endWhenComplete();
    }

    onPlayerLeft(): void {
        if (!this.isAsking || this.#disconnectGrace.isPending) return;
        this.#disconnectGrace.start(() => this.#endWhenComplete(), DISCONNECT_GRACE_MS);
    }

    onPlayerBack(): void {
        this.#disconnectGrace.cancel();
    }

    /**
     * After a dropout: sends what could not leave, and asks a question again
     * that the relay does not know, with the time that is left.
     * @param isRestored - the relay was restarted and has forgotten the question
     */
    catchUp(isRestored: boolean): void {
        if (this.#unsentResults && this.#send(this.#unsentResults)) this.#unsentResults = null;
        if (this.#isRevealUnsent) this.#isRevealUnsent = !this.#send({ type: 'reveal_final' });
        this.#endWhenComplete();
        if (this.isAsking && (isRestored || this.#isQuestionUnsent)) this.#askAgain(isRestored);
    }

    #withGame(action: (game: Game) => void): void {
        if (this.#game) action(this.#game);
    }

    get #secondsSinceAsked(): number {
        return (Date.now() - this.#askedAt) / 1000;
    }

    #announce(game: Game): void {
        // Also after a double click: the next question is under way already.
        if (this.#stage === 'announced' || this.isAsking) return;
        this.#stage = 'announced';
        hideButtons();
        this.#disconnectGrace.cancel();
        this.#players.forgetAnswers();
        raiseTopicScreen(game);
        this.#music.playJingle('new_question', 'question', () => this.#ask(game));
    }

    /** On the board and on the phones in the same moment. */
    #ask(game: Game): void {
        const { seconds } = game.question;
        this.#stage = 'asking';
        this.#askedAt = Date.now();
        this.#secondsBefore = 0;
        showQuestion(game, this.#players);
        boardCountdown.start(seconds, {
            onEnd: () => {
                this.#lastAnswers.start(() => this.#end(game), LAST_ANSWERS_MS);
            },
        });
        this.#isQuestionUnsent = !this.#send(this.#questionMessage(game));
        if (this.#isQuestionUnsent) {
            showMessage(
                'Keine Verbindung zum Server. Die Frage kommt nach dem Wiederverbinden.',
                'error'
            );
        }
        lowerTopicScreen();
    }

    #questionMessage(game: Game): StartQuestionMessage {
        return questionMessage(game.question, {
            index: game.index,
            total: game.roundCount,
            doublePoints: game.isDouble(game.index),
        });
    }

    #askAgain(isRestored: boolean): void {
        const game = this.#game;
        if (!game) return;
        const secondsPassed = this.#secondsSinceAsked;
        const secondsLeft = game.question.seconds - secondsPassed;
        this.#isQuestionUnsent = false;
        // The round is about to end anyway.
        if (secondsLeft < 1) return;
        this.#secondsBefore = secondsPassed;
        this.#send({
            ...this.#questionMessage(game),
            duration: Math.ceil(secondsLeft),
            // Those who have answered already stay counted.
            resume: isRestored,
        });
    }

    #endWhenComplete(): void {
        if (this.#game && this.#players.haveAllAnswered) this.#end(this.#game);
    }

    #end(game: Game): void {
        if (!this.isAsking) return;
        this.#stage = 'answered';
        boardCountdown.stop();
        this.#lastAnswers.cancel();
        this.#disconnectGrace.cancel();
        game.score(this.#players);
        showSolution(game, this.#players);
        this.#sendResults(game);
        // After the last question there are no standings: they would give away
        // who wins. The button comes with the end of the jingle, so a late tap
        // cannot skip the solution.
        const button = game.isLastRound ? buttons.results : buttons.standings;
        this.#music.playJingle('time_up', 'leaderboard', () => offer(button));
    }

    /**
     * The place goes only to the player it belongs to: names and points of
     * others never reach a phone. The points are for those who come back.
     */
    #sendResults(game: Game): void {
        const players = this.#players.all;
        const results: SendResultsMessage = {
            type: 'send_results',
            correct: game.question.correct,
            isFinal: game.isLastRound,
            playerScores: Object.fromEntries(players.map(({ id, score }) => [id, score])),
            playerPlaces: Object.fromEntries(
                players.flatMap(({ id, place }) => (place ? [[id, place]] : []))
            ),
            team: game.team,
        };
        this.#unsentResults = this.#send(results) ? null : results;
    }

    #showStandings(game: Game): void {
        hideButtons();
        showStandings(game, this.#players);
        // To finish early only makes sense while that skips a question.
        setHidden(buttons.last, game.roundsLeft < 2);
        offer(buttons.next);
    }

    #showResults(game: Game): void {
        this.#stage = 'finished';
        hideButtons();
        // A single topic would only repeat the class result: then the way to a
        // new quiz is right here.
        const hasTopics = game.topics.length > 1;
        setHidden(buttons.topics, !hasTopics);
        if (!hasTopics) buttons.topics.after(buttons.newQuiz);
        showPodium(this.#players.ranking, game.team, () => this.#music.applaud());
        // The phones have their places already and wait for the podium.
        this.#isRevealUnsent = !this.#send({ type: 'reveal_final' });
    }
}
