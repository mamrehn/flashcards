/** Joining a room, its door, and what is shown of a player. */
import { randomUUID } from 'node:crypto';
import type { Connection } from '../connection.ts';
import { asRoomCode, asSessionId, asString } from '../json.ts';
import { MAX_PENDING_JOINS } from '../limits.ts';
import type { RoomRegistry } from '../room-registry.ts';
import type { Knock, Room } from '../room.ts';
import { FALLBACK_NAME, sanitizeAvatar, sanitizeName } from '../sanitize.ts';
import { admitNewPlayer, takeSeat } from '../seating.ts';
import { forHost, forPlayer, type HandlerMap, type Incoming, refuseSecondSeat } from './handler.ts';

/**
 * Parks the connection until the host admits it (as a new player, or onto a
 * dropped-out player's seat) or turns it away.
 */
function knock(room: Room, connection: Connection, name: string, avatar: string): void {
    if (room.knocks.size >= MAX_PENDING_JOINS) {
        connection.sendError(
            'JOIN_QUEUE_FULL',
            'Zu viele offene Beitrittsanfragen. Bitte später erneut versuchen.'
        );
        return;
    }
    const requestId = `req-${randomUUID()}`;
    room.knocks.set(requestId, { connection, name, avatar });
    connection.seat = { kind: 'knocking', roomId: room.id, requestId };
    connection.send({ type: 'join_pending', requestId, playerName: name });
    room.sendToHost({ type: 'join_request', requestId, name, avatar });
}

/** The request is answered: it leaves the host's list and the connection is free again. */
function closeKnock(room: Room, requestId: string, { connection }: Knock): void {
    room.knocks.delete(requestId);
    connection.leaveSeat();
    room.sendToHost({ type: 'join_request_resolved', requestId });
}

function setRoomLock(room: Room, message: Incoming<'set_room_lock'>): void {
    room.isLocked = message.locked === true;
    room.sendToHost({ type: 'room_lock', locked: room.isLocked });
    if (room.isLocked) return;
    // Unlocking opens the door for everyone who was knocking.
    for (const [requestId, request] of room.knocks) {
        closeKnock(room, requestId, request);
        if (request.connection.isOpen) {
            admitNewPlayer(room, request.connection, request.name, request.avatar);
        }
    }
}

/**
 * Gives a newcomer the seat of a dropped-out player: it keeps their name, score
 * and vote, so re-admitting someone after e.g. a laptop restart can never create
 * a second ballot.
 */
function assignSeat(room: Room, requestId: string, request: Knock, wantedSeat: unknown): void {
    const sessionId = asSessionId(wantedSeat);
    const player = sessionId ? room.players.get(sessionId) : undefined;
    if (!sessionId || !player || player.connection) {
        room.host?.sendError('SEAT_TAKEN', 'Dieser Platz ist nicht frei.');
        return;
    }
    closeKnock(room, requestId, request);
    if (request.connection.isOpen) {
        takeSeat(room, sessionId, player, request.connection, request.avatar);
    }
}

function resolveJoin(room: Room, message: Incoming<'resolve_join'>): void {
    const requestId = asString(message.requestId, 64);
    const request = room.knocks.get(requestId);
    if (!request) {
        room.host?.sendError('REQUEST_NOT_FOUND', 'Diese Beitrittsanfrage ist nicht mehr offen.');
        return;
    }
    const { decision } = message;
    if (decision === 'assign') {
        assignSeat(room, requestId, request, message.sessionId);
        return;
    }
    closeKnock(room, requestId, request);
    if (!request.connection.isOpen) return;
    if (decision === 'admit') {
        admitNewPlayer(room, request.connection, request.name, request.avatar);
    } else {
        request.connection.sendError(
            'JOIN_DENIED',
            'Die Lehrkraft hat den Beitritt nicht zugelassen.'
        );
    }
}

/**
 * The host overrides a display name (censoring). The player is told and cannot
 * change it back: reconnects keep the name stored here.
 */
function renamePlayer(room: Room, message: Incoming<'rename_player'>, host: Connection): void {
    if (room.phase === 'question') {
        host.sendError(
            'RENAME_NOT_ALLOWED',
            'Namen können während einer laufenden Frage nicht geändert werden.'
        );
        return;
    }
    const sessionId = asSessionId(message.sessionId);
    const player = sessionId ? room.players.get(sessionId) : undefined;
    if (!sessionId || !player) {
        host.sendError('PLAYER_NOT_FOUND', 'Spieler nicht gefunden.');
        return;
    }
    const name = sanitizeName(message.name);
    if (!name) {
        host.sendError('NAME_INVALID', 'Der Name muss Buchstaben oder Ziffern enthalten.');
        return;
    }
    player.name = name;
    player.connection?.send({ type: 'name_changed', name });
    host.send({ type: 'player_renamed', sessionId, name });
}

export function playerHandlers(
    rooms: RoomRegistry
): Pick<HandlerMap, 'join' | 'set_room_lock' | 'resolve_join' | 'rename_player' | 'update_avatar'> {
    function join(connection: Connection, message: Incoming<'join'>): void {
        // One seat per connection. A second `join` on the same socket used to
        // create another player bound to it, and on close only the last one was
        // marked disconnected — the rest stayed "connected" forever, stalling
        // "everyone answered" and filling the room with ghosts.
        if (connection.seat.kind !== 'none') {
            refuseSecondSeat(connection);
            return;
        }
        const room = rooms.get(asRoomCode(message.roomCode));
        if (!room) {
            connection.sendError('ROOM_NOT_FOUND', 'Raum nicht gefunden.');
            return;
        }
        const avatar = sanitizeAvatar(message.avatar);

        // Known seat → reconnect. Works in locked rooms too: a page reload, a
        // network drop or a restarted laptop keeps its session.
        const sessionId = asSessionId(message.sessionId);
        const player = sessionId ? room.players.get(sessionId) : undefined;
        if (sessionId && player) {
            takeSeat(room, sessionId, player, connection, avatar);
            return;
        }
        const name = sanitizeName(message.playerName) || FALLBACK_NAME;
        if (room.isLocked) knock(room, connection, name, avatar);
        else admitNewPlayer(room, connection, name, avatar);
    }

    return {
        join,
        set_room_lock: forHost(rooms, setRoomLock),
        resolve_join: forHost(rooms, resolveJoin),
        rename_player: forHost(rooms, renamePlayer),
        update_avatar: forPlayer(rooms, (room, player, sessionId, message) => {
            player.avatar = sanitizeAvatar(message.avatar);
            room.sendToHost({ type: 'player_avatar', sessionId, avatar: player.avatar });
        }),
    };
}
