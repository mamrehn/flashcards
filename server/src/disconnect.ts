import type { Connection } from './connection.ts';
import { HOST_GRACE_MS } from './limits.ts';
import type { RoomRegistry } from './room-registry.ts';
import type { Room } from './room.ts';

function hostLeft(rooms: RoomRegistry, room: Room): void {
    room.host = null;
    console.log(`Host disconnected from room ${room.id}, grace period started`);
    room.hostGraceTimer = setTimeout(() => {
        if (!room.host && rooms.get(room.id) === room) rooms.end(room, 'host did not come back');
    }, HOST_GRACE_MS);
}

function playerLeft(room: Room, sessionId: string, connection: Connection): void {
    const player = room.players.get(sessionId);
    if (player?.connection !== connection) return;
    player.connection = null;
    room.sendToHost({
        type: 'player_left',
        sessionId,
        name: player.name,
        playerCount: room.connectedPlayerCount(),
    });
    console.log(`Player disconnected from room ${room.id}`);
}

/**
 * A connection is gone. Its seat stays for a while, so host and players can
 * come back to it.
 *
 * An old socket may close after a new one has already taken its place (a page
 * reload races the old socket's end, or that one only times out a minute
 * later). Acting on it would throw out the active host or player, so only the
 * connection that still holds the seat counts.
 */
export function handleDisconnect(rooms: RoomRegistry, connection: Connection): void {
    const { seat } = connection;
    if (seat.kind === 'none') return;
    const room = rooms.get(seat.roomId);
    if (!room) return;
    if (seat.kind === 'player') {
        playerLeft(room, seat.sessionId, connection);
    } else if (seat.kind === 'host') {
        if (room.host === connection) hostLeft(rooms, room);
    } else {
        // A knock that gives up (tab closed) disappears from the host's list.
        connection.leaveSeat();
        const { requestId } = seat;
        if (room.knocks.delete(requestId)) {
            room.sendToHost({ type: 'join_request_cancelled', requestId });
        }
    }
}
