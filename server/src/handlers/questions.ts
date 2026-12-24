/** Questions, answers and results. */
import type { Connection } from '../connection.ts';
import { isFiniteNumber, isIntegerBetween, isPlainObject } from '../json.ts';
import {
    DEFAULT_DURATION_SEC,
    MAX_ANSWER_INDICES,
    MAX_COUNTER,
    MAX_DURATION_SEC,
    MAX_OPTION_CHARS,
    MAX_OPTIONS_PER_QUESTION,
    MAX_QUESTION_CHARS,
} from '../limits.ts';
import type { ErrorCode, MatchingLayout, QuestionPayload } from '../protocol.ts';
import type { RoomRegistry } from '../room-registry.ts';
import { type Room, RunningQuestion } from '../room.ts';
import {
    sanitizeCategories,
    sanitizeIndexList,
    sanitizeLeaderboard,
    sanitizeMatching,
    sanitizePlace,
    sanitizeTeam,
} from '../sanitize.ts';
import { resultExtras } from '../seating.ts';
import { forHost, type HandlerMap, type Incoming } from './handler.ts';

/** Name of a highlight.js language ("python", "csharp", "c#"). */
const CODE_LANGUAGE = /^[\d#+a-z-]{1,32}$/i;

class InvalidQuestion extends Error {
    readonly code: ErrorCode;

    constructor(code: ErrorCode, message: string) {
        super(message);
        this.code = code;
    }
}

function readQuestionText({ question }: Incoming<'start_question'>): string {
    if (typeof question === 'string' && question.length <= MAX_QUESTION_CHARS) return question;
    throw new InvalidQuestion('QUESTION_INVALID', 'Frage ist zu lang oder ungültig.');
}

function isOption(option: unknown): option is string {
    return typeof option === 'string' && option.length <= MAX_OPTION_CHARS;
}

function readOptions({ options }: Incoming<'start_question'>): string[] {
    if (!Array.isArray(options) || options.length > MAX_OPTIONS_PER_QUESTION) {
        throw new InvalidQuestion(
            'OPTIONS_LIMIT',
            `Zu viele Optionen (max. ${MAX_OPTIONS_PER_QUESTION}).`
        );
    }
    if (options.every((option) => isOption(option))) return [...options];
    throw new InvalidQuestion('OPTION_INVALID', 'Eine Option ist zu lang oder ungültig.');
}

/**
 * The code under the question (deck field `code`). An invalid language is
 * dropped, not refused: the code still shows, just without highlighting.
 */
function readCode({
    code,
    codeLanguage,
}: Incoming<'start_question'>): Pick<QuestionPayload, 'code' | 'codeLanguage'> {
    if (code !== undefined && !(typeof code === 'string' && code.length <= MAX_QUESTION_CHARS)) {
        throw new InvalidQuestion(
            'QUESTION_INVALID',
            'Der Code zur Frage ist zu lang oder ungültig.'
        );
    }
    return {
        ...(code ? { code } : {}),
        ...(typeof codeLanguage === 'string' && CODE_LANGUAGE.test(codeLanguage)
            ? { codeLanguage }
            : {}),
    };
}

/**
 * The layout must fit the options; without it the phones would show the terms
 * and assignments as answer buttons.
 */
function readMatching(
    { matching }: Incoming<'start_question'>,
    optionCount: number
): MatchingLayout | null {
    if (matching === undefined) return null;
    const layout = sanitizeMatching(matching, optionCount);
    if (layout) return layout;
    throw new InvalidQuestion('QUESTION_INVALID', 'Die Zuordnungsfrage ist ungültig.');
}

function readDuration({ duration }: Incoming<'start_question'>): number {
    return isFiniteNumber(duration) && duration >= 0 && duration <= MAX_DURATION_SEC
        ? duration
        : DEFAULT_DURATION_SEC;
}

/**
 * What the players get of a `start_question`.
 * @throws {InvalidQuestion}
 */
function readQuestion(message: Incoming<'start_question'>): QuestionPayload {
    const question = readQuestionText(message);
    const options = readOptions(message);
    const code = readCode(message);
    const matching = readMatching(message, options.length);
    const categories = sanitizeCategories(message.categories);
    const { index, total } = message;
    return {
        type: 'question',
        question,
        // Only questions that have them carry the optional fields.
        ...code,
        options,
        ...(matching ? { matching } : {}),
        index: isFiniteNumber(index) && index >= 0 ? Math.min(index, MAX_COUNTER) : 0,
        total: isFiniteNumber(total) && total > 0 ? Math.min(total, MAX_COUNTER) : 1,
        duration: readDuration(message),
        // For the player's own overview at the end; the phone does not show
        // them while the question runs.
        ...(categories.length > 0 ? { categories } : {}),
        // Scoring is computed by the host, so this is purely cosmetic.
        doublePoints: message.doublePoints === true,
        anonymous: message.anonymous === true,
    };
}

/**
 * Validates before anything changes and answers with an error rather than
 * silently dropping, so the host can show a useful message instead of advancing
 * into a "voting" state nobody else sees.
 */
function startQuestion(room: Room, message: Incoming<'start_question'>, host: Connection): void {
    let payload: QuestionPayload;
    try {
        payload = readQuestion(message);
    } catch (error) {
        if (!(error instanceof InvalidQuestion)) throw error;
        host.sendError(error.code, error.message);
        return;
    }
    const isResume = message.resume === true;
    room.question = new RunningQuestion(payload);
    room.questionIndex = payload.index;
    room.phase = 'question';
    room.finalSnapshot = null;

    for (const player of room.players.values()) {
        if (!isResume) {
            player.hasAnswered = false;
            player.currentAnswer = null;
        }
        player.connection?.send({
            ...payload,
            remaining: payload.duration || null,
            // Who answered before the restart gets the locked view straight away.
            alreadySubmitted: player.hasAnswered,
        });
    }
}

/** Integer indices into the options of the question; anything else can't score anyway. */
function readAnswer(
    { answerData }: Incoming<'submit_answer'>,
    optionCount: number
): number[] | null {
    if (!Array.isArray(answerData) || answerData.length > MAX_ANSWER_INDICES) return null;
    const isIndex = (index: unknown): index is number =>
        isIntegerBetween(index, 0, optionCount - 1);
    return answerData.every((index) => isIndex(index)) ? [...answerData] : null;
}

/**
 * Closes an anonymous vote and hands the host the ballots. Idempotent until the
 * next question, so a host that drops mid-collect can simply ask again.
 */
function collectBallots(room: Room, _message: Incoming<'collect_ballots'>, host: Connection): void {
    if (!room.question?.payload.anonymous) {
        host.sendError('NO_ACTIVE_QUESTION', 'Keine aktive geheime Abstimmung.');
        return;
    }
    if (room.phase === 'question') {
        room.phase = 'closed';
        room.question.shuffleBallots();
    }
    host.send({ type: 'ballots', ballots: room.question.ballots });
}

/** Takes over the scores and places the host computed. */
function storeScores(room: Room, { playerScores, playerPlaces }: Incoming<'send_results'>): void {
    const scores = new Map(Object.entries(isPlainObject(playerScores) ? playerScores : {}));
    const places = new Map(Object.entries(isPlainObject(playerPlaces) ? playerPlaces : {}));
    for (const [sessionId, player] of room.players) {
        const score = scores.get(sessionId);
        if (isFiniteNumber(score) && score >= 0) player.score = score;
        player.place = sanitizePlace(places.get(sessionId));
    }
}

function sendResults(room: Room, message: Incoming<'send_results'>): void {
    storeScores(room, message);
    const team = sanitizeTeam(message.team);
    const leaderboard = sanitizeLeaderboard(message.leaderboard);
    const correct = sanitizeIndexList(message.correct);
    const isFinal = message.isFinal === true;
    const { questionIndex } = room;

    room.phase = isFinal ? 'final' : 'result';
    room.question = null;
    if (isFinal) {
        room.finalSnapshot = { correct, leaderboard, team, questionIndex };
        // The place is sent now but stays hidden on players' phones until the
        // host triggers the podium (`reveal_final`).
        room.isFinalRevealed = false;
    }
    for (const player of room.players.values()) {
        player.connection?.send({
            type: 'result',
            correct,
            isFinal,
            questionIndex,
            leaderboard,
            playerScore: player.score,
            ...resultExtras(player, team),
        });
    }
}

/**
 * Adds one option to the running question. Used by polls about the players
 * themselves when a late-joiner arrives during the vote. Ballots already cast
 * stay valid because options are only appended, never inserted or reordered.
 */
function appendOption(room: Room, { option }: Incoming<'append_option'>, host: Connection): void {
    if (!isOption(option) || option.length === 0) {
        host.sendError('APPEND_REJECTED', 'Ungültige Option.');
        return;
    }
    if (room.phase !== 'question' || !room.question) {
        host.sendError('APPEND_REJECTED', 'Keine aktive Frage.');
        return;
    }
    const { options } = room.question.payload;
    if (options.length >= MAX_OPTIONS_PER_QUESTION) {
        host.sendError(
            'APPEND_REJECTED',
            `Maximale Anzahl Optionen (${MAX_OPTIONS_PER_QUESTION}) erreicht.`
        );
        return;
    }
    // Changes the payload itself, so a player who reconnects mid-vote gets the
    // current option list, not the stale original.
    options.push(option);
    room.sendToPlayers({ type: 'option_appended', option });
}

export function questionHandlers(
    rooms: RoomRegistry
): Pick<
    HandlerMap,
    | 'start_question'
    | 'submit_answer'
    | 'collect_ballots'
    | 'send_results'
    | 'reveal_final'
    | 'append_option'
> {
    function submitAnswer(connection: Connection, message: Incoming<'submit_answer'>): void {
        const { seat } = connection;
        const room = seat.kind === 'player' ? rooms.get(seat.roomId) : undefined;
        if (seat.kind !== 'player' || !room) {
            connection.sendError('ROOM_INACTIVE', 'Raum nicht mehr aktiv.');
            return;
        }
        const { sessionId } = seat;
        const player = room.players.get(sessionId);
        if (!player) {
            connection.sendError('PLAYER_NOT_FOUND', 'Spieler nicht gefunden.');
            return;
        }
        // Outside a question there is nothing to answer. The first answer wins:
        // the host scores the first one it sees, and an anonymous ballot must
        // never be cast twice.
        if (room.phase !== 'question' || !room.question || player.hasAnswered) return;
        const answer = readAnswer(message, room.question.payload.options.length);
        if (!answer) return;

        player.hasAnswered = true;
        if (room.question.payload.anonymous) {
            // The ballot is stored without the voter; the host only learns
            // *that* this player voted (for the counter and the early end).
            room.question.ballots.push(answer);
            player.currentAnswer = null;
            room.sendToHost({ type: 'player_answered', sessionId, anonymous: true });
            return;
        }
        // Kept so a reconnect can show "already answered".
        player.currentAnswer = answer;
        const now = Date.now();
        room.sendToHost({
            type: 'player_answered',
            sessionId,
            name: player.name,
            answerData: answer,
            answerTime: now,
            elapsedMs: room.question.elapsedMs(now),
        });
    }

    return {
        start_question: forHost(rooms, startQuestion),
        submit_answer: submitAnswer,
        collect_ballots: forHost(rooms, collectBallots),
        send_results: forHost(rooms, sendResults),
        /** The podium is out: reconnecting players get their place right away, too. */
        reveal_final: forHost(rooms, (room) => {
            room.isFinalRevealed = true;
            room.sendToPlayers({ type: 'reveal_final' });
        }),
        append_option: forHost(rooms, appendOption),
    };
}
