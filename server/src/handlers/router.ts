import type { Connection } from '../connection.ts';
import { isPlainObject, type JsonObject } from '../json.ts';
import type { RoomRegistry } from '../room-registry.ts';
import type { Handler, HandlerMap } from './handler.ts';
import { hostRoomHandlers } from './host-room.ts';
import { lobbyHandlers } from './lobby.ts';
import { playerHandlers } from './players.ts';
import { questionHandlers } from './questions.ts';

/**
 * Everything assumes an object with a string `type`. `null`, numbers, arrays
 * and strings are all valid JSON and used to crash the process on the first
 * property access.
 */
function parseMessage(text: string): (JsonObject & { readonly type: string }) | null {
    let message: unknown;
    try {
        message = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isPlainObject(message)) return null;
    const { type } = message;
    return typeof type === 'string' ? { ...message, type } : null;
}

/** Hands each message to the handler of its type. */
export function createRouter(rooms: RoomRegistry): (connection: Connection, text: string) => void {
    const handlers = new Map<string, Handler>(
        Object.entries({
            // The client uses the ack to confirm that the server still responds
            // (the browser answers the WebSocket ping/pong without telling the page).
            heartbeat: (connection) => {
                connection.send({ type: 'heartbeat_ack' });
            },
            ...hostRoomHandlers(rooms),
            ...playerHandlers(rooms),
            ...lobbyHandlers(rooms),
            ...questionHandlers(rooms),
        } satisfies HandlerMap)
    );
    return (connection, text) => {
        const message = parseMessage(text);
        if (!message) {
            connection.sendError('BAD_MESSAGE', 'Ungültiges Nachrichtenformat.');
            return;
        }
        // Proof that the client is alive, same as a pong. Without this, a
        // client sending every second could still be terminated for "missed
        // pongs" if its browser happened to throttle the auto-pong.
        connection.markAlive();
        const handle = handlers.get(message.type);
        if (!handle) {
            console.warn(`Unknown message type: ${message.type.slice(0, 40)}`);
            return;
        }
        // Last line of defence: a handler bug must cost one message, never the
        // process (and with it every room on this machine).
        try {
            handle(connection, message);
        } catch (error) {
            console.error(`Handler "${message.type}" failed:`, error);
        }
    };
}
