import type { Connection } from '../connection.ts';
import type { JsonObject } from '../json.ts';
import type { ClientMessage } from '../protocol.ts';
import type { RoomRegistry } from '../room-registry.ts';
import type { Player, Room } from '../room.ts';

/** `message` has a known `type`; none of its other fields is checked yet. */
export type Handler = (connection: Connection, message: JsonObject) => void;
export type HandlerMap = Record<ClientMessage['type'], Handler>;

/** A message only the host of a running room may send; from anybody else it is ignored. */
export function forHost(
    rooms: RoomRegistry,
    handle: (room: Room, message: JsonObject, host: Connection) => void
): Handler {
    return (connection, message) => {
        const room = rooms.hostedBy(connection);
        if (room) handle(room, message, connection);
    };
}

/** A message only a player of a running room may send; from anybody else it is ignored. */
export function forPlayer(
    rooms: RoomRegistry,
    handle: (room: Room, player: Player, sessionId: string, message: JsonObject) => void
): Handler {
    return ({ seat }, message) => {
        if (seat.kind !== 'player') return;
        const room = rooms.get(seat.roomId);
        const player = room?.players.get(seat.sessionId);
        if (room && player) handle(room, player, seat.sessionId, message);
    };
}

/** One seat per connection: a player cannot open a room as well. */
export function refuseIfPlayer(connection: Connection): boolean {
    const { kind } = connection.seat;
    if (kind !== 'player' && kind !== 'knocking') return false;
    refuseSecondSeat(connection);
    return true;
}

export function refuseSecondSeat(connection: Connection): void {
    connection.sendError('ALREADY_JOINED', 'Diese Verbindung ist bereits einem Raum beigetreten.');
}
