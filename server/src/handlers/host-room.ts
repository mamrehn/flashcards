/** Opening, regaining, restoring and closing a room. */
import type { Connection } from '../connection.ts';
import {
    asRoomCode,
    asScore,
    asSessionId,
    isFiniteNumber,
    isPlainObject,
    type Unchecked,
} from '../json.ts';
import { MAX_COUNTER, MAX_PLAYERS_PER_ROOM, RESTORE_INTERVAL_MS } from '../limits.ts';
import type { RestoredPlayer, RoomPhase } from '../protocol.ts';
import { newSessionId, type RoomRegistry } from '../room-registry.ts';
import { Room } from '../room.ts';
import {
    FALLBACK_NAME,
    sanitizeAvatar,
    sanitizeIndexList,
    sanitizeLeaderboard,
    sanitizeName,
    sanitizePlace,
    sanitizeTeam,
} from '../sanitize.ts';
import { forHost, type HandlerMap, type Incoming, refuseIfPlayer } from './handler.ts';

/** An interrupted question is not restored but resumed by the host (`start_question`). */
const RESTORABLE_PHASES: ReadonlySet<unknown> = new Set<RoomPhase>(['lobby', 'result', 'final']);

function isRestorablePhase(phase: unknown): phase is RoomPhase {
    return RESTORABLE_PHASES.has(phase);
}

function refuseBusy(connection: Connection): void {
    connection.sendError('SERVER_BUSY', 'Server überlastet. Bitte versuche es später erneut.');
}

function takeHostSeat(room: Room, connection: Connection): void {
    if (room.host !== connection) room.host?.replace();
    room.host = connection;
    connection.seat = { kind: 'host', roomId: room.id };
}

function restorePlayers(room: Room, players: unknown): void {
    if (!Array.isArray(players)) return;
    for (const entry of players.slice(0, MAX_PLAYERS_PER_ROOM)) {
        if (!isPlainObject(entry)) continue;
        const player: Unchecked<RestoredPlayer> = entry;
        const sessionId = asSessionId(player.id);
        if (!sessionId) continue;
        room.players.set(sessionId, {
            name: sanitizeName(player.name) || FALLBACK_NAME,
            avatar: sanitizeAvatar(player.avatar),
            score: asScore(player.score),
            place: sanitizePlace(player.place),
            connection: null,
            // Lets a reconnecting player see "already answered" once the host
            // resumes the interrupted question.
            hasAnswered: player.hasAnswered === true,
            currentAnswer: null,
        });
    }
}

/**
 * The phase the game was in when the server went away, so reconnecting players
 * land on the right screen.
 */
function restoreProgress(room: Room, message: Incoming<'restore_room'>): void {
    const { phase, questionIndex } = message;
    if (isRestorablePhase(phase)) room.phase = phase;
    if (isFiniteNumber(questionIndex) && questionIndex >= 0) {
        room.questionIndex = Math.min(Math.floor(questionIndex), MAX_COUNTER);
    }
    if (room.phase === 'final') {
        room.finalSnapshot = {
            correct: sanitizeIndexList(message.correct),
            leaderboard: sanitizeLeaderboard(message.leaderboard),
            team: sanitizeTeam(message.team),
            questionIndex: room.questionIndex,
        };
        room.isFinalRevealed = message.finalRevealed === true;
    }
    room.isLocked = message.locked === true;
}

/** The relay may have been restarted: a host with a session can restore its room. */
function refuseMissingRoom(connection: Connection, roomId: string, sessionId: string | null): void {
    if (!sessionId) {
        connection.sendError('ROOM_NOT_FOUND', 'Raum nicht gefunden.');
        return;
    }
    connection.send({ type: 'room_not_found_try_restore', roomId, sessionId });
    console.log(`Host tried to reconnect to missing room ${roomId}, suggesting restoration`);
}

/** True when this connection restored a room a moment ago; it is told to wait. */
function refuseTooSoon(connection: Connection): boolean {
    const now = Date.now();
    if (now - connection.restoredAt < RESTORE_INTERVAL_MS) {
        connection.sendError(
            'RESTORE_THROTTLED',
            'Bitte warte einen Moment vor der nächsten Wiederherstellung.'
        );
        return true;
    }
    connection.restoredAt = now;
    return false;
}

export function hostRoomHandlers(
    rooms: RoomRegistry
): Pick<HandlerMap, 'create_room' | 'reconnect_host' | 'restore_room' | 'terminate'> {
    function createRoom(connection: Connection): void {
        if (refuseIfPlayer(connection)) return;
        rooms.endHostedBy(connection);
        const roomId = rooms.newRoomId();
        if (!roomId) {
            refuseBusy(connection);
            return;
        }
        const sessionId = newSessionId();
        rooms.open(new Room(roomId, sessionId, connection));
        connection.seat = { kind: 'host', roomId };
        connection.send({ type: 'room_created', roomId, sessionId });
        console.log(`Room ${roomId} created`);
    }

    function reconnectHost(connection: Connection, message: Incoming<'reconnect_host'>): void {
        const roomId = asRoomCode(message.roomId);
        const sessionId = asSessionId(message.sessionId);
        if (refuseIfPlayer(connection)) return;
        const room = rooms.get(roomId);
        if (!room) {
            refuseMissingRoom(connection, roomId, sessionId);
            return;
        }
        if (room.hostSessionId !== sessionId) {
            connection.sendError('INVALID_SESSION', 'Ungültige Session-ID für diesen Raum.');
            return;
        }
        clearTimeout(room.hostGraceTimer);
        takeHostSeat(room, connection);
        // Includes per-player answer state so a host whose connection briefly
        // dropped during voting can rebuild its answers — otherwise submissions
        // made during the blip are recorded here but invisible to the host, and
        // "everyone has voted" never comes true.
        connection.send({
            type: 'host_reconnected',
            roomId,
            players: room.playerStates(),
            categories: room.categories,
            musicTally: room.music.tally(),
            musicLocked: room.music.isLocked,
            musicWinner: room.music.winner,
            lobbyMusic: room.music.lobbyTheme,
            phase: room.phase,
            locked: room.isLocked,
            pendingJoins: room.joinRequests(),
        });
        console.log(`Host reconnected to room ${roomId}`);
    }

    function restoreRoom(connection: Connection, message: Incoming<'restore_room'>): void {
        if (refuseTooSoon(connection)) return;
        const wantedId = asRoomCode(message.roomId);
        const sessionId = asSessionId(message.sessionId);
        if (!wantedId || !sessionId) {
            connection.sendError(
                'RESTORE_INVALID',
                'Wiederherstellung fehlgeschlagen: Fehlende Daten.'
            );
            return;
        }
        if (refuseIfPlayer(connection)) return;

        const existing = rooms.get(wantedId);
        if (existing?.hostSessionId === sessionId) {
            // It's this host's room, just reconnect normally
            reconnectHost(connection, message);
            return;
        }
        // Code taken by someone else — restore under a new one.
        const roomId = existing ? rooms.newRoomId() : wantedId;
        if (!roomId) {
            refuseBusy(connection);
            return;
        }
        rooms.endHostedBy(connection);
        // Only the sanitized copy is ever stored or echoed back.
        const room = new Room(roomId, sessionId, connection);
        restorePlayers(room, message.players);
        restoreProgress(room, message);
        rooms.open(room);
        connection.seat = { kind: 'host', roomId };
        connection.send({
            type: 'host_reconnected',
            roomId,
            players: room.playerStates(),
            phase: room.phase,
            locked: room.isLocked,
            pendingJoins: [],
            isRestored: true,
        });
        console.log(`Room ${roomId} restored`);
    }

    return {
        create_room: createRoom,
        reconnect_host: reconnectHost,
        restore_room: restoreRoom,
        terminate: forHost(rooms, (room) => {
            rooms.end(room, 'by the host');
        }),
    };
}
