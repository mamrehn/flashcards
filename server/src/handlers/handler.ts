import type { Connection } from '../connection.ts';
import type { JsonObject, Unchecked } from '../json.ts';
import type { ClientMessage } from '../protocol.ts';
import type { RoomRegistry } from '../room-registry.ts';
import type { Player, Room } from '../room.ts';

/** A message of a known type; none of its other fields is checked yet. */
export type Incoming<Type extends ClientMessage['type']> = Unchecked<
    Extract<ClientMessage, { readonly type: Type }>
>;
export type Handler<Message = JsonObject> = (connection: Connection, message: Message) => void;
/** Each handler only sees the fields that the protocol has for its message. */
export type HandlerMap = {
    readonly [Type in ClientMessage['type']]: Handler<Incoming<Type>>;
};

/** A message only the host of a running room may send; from anybody else it is ignored. */
export function forHost<Message>(
    rooms: RoomRegistry,
    handle: (room: Room, message: Message, host: Connection) => void
): Handler<Message> {
    return (connection, message) => {
        const room = rooms.hostedBy(connection);
        if (room) handle(room, message, connection);
    };
}

/** A message only a player of a running room may send; from anybody else it is ignored. */
export function forPlayer<Message>(
    rooms: RoomRegistry,
    handle: (room: Room, player: Player, sessionId: string, message: Message) => void
): Handler<Message> {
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
