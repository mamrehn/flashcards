import { randomUUID } from 'node:crypto';
import type { Connection } from './connection.ts';
import { ROOM_MAX_AGE_MS } from './limits.ts';
import type { Room } from './room.ts';

/** Without 0/O and 1/I, to avoid mis-keying the room code. */
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 4;
const MAX_CODE_ATTEMPTS = 100;

export function newSessionId(): string {
    return `sess-${randomUUID()}`;
}

function randomCode(): string {
    return Array.from({ length: CODE_LENGTH }, () =>
        CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length))
    ).join('');
}

/** All rooms of this process; they live in memory only. */
export class RoomRegistry {
    readonly #rooms = new Map<string, Room>();

    get(roomId: string): Room | undefined {
        return this.#rooms.get(roomId);
    }

    /** Null when no free code was found. */
    newRoomId(): string | null {
        for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
            const code = randomCode();
            if (!this.#rooms.has(code)) return code;
        }
        return null;
    }

    /** Opens the room and starts the clock on its fixed maximum age. */
    open(room: Room): void {
        this.#rooms.set(room.id, room);
        room.expiryTimer = setTimeout(() => {
            this.end(room, 'expired', { tellHost: true });
        }, ROOM_MAX_AGE_MS);
    }

    /**
     * The room this connection currently hosts. Authority is bound to the live
     * host connection, not to knowledge of the session id: after a host
     * reconnects, the superseded socket (old tab, stale connection) loses all
     * host powers.
     */
    hostedBy(connection: Connection): Room | null {
        const { seat } = connection;
        const room = seat.kind === 'host' ? this.get(seat.roomId) : undefined;
        return room?.host === connection ? room : null;
    }

    /**
     * Ends a room for everyone in it: the players, those still knocking at a
     * locked door, and the host unless it ended the room itself.
     */
    end(room: Room, reason: string, { tellHost = false } = {}): void {
        room.sendToPlayers({ type: 'quiz_terminated' });
        for (const { connection } of room.knocks.values()) {
            connection.send({ type: 'quiz_terminated' });
        }
        if (tellHost) room.sendToHost({ type: 'quiz_terminated' });
        this.#remove(room);
        console.log(`Room ${room.id} ended (${reason})`);
    }

    /**
     * Ends the room this connection hosts, if any. Called before a host opens
     * another one so a single connection can never accumulate more than one
     * room: this bounds create/restore spam and cleanly ends the previous game.
     */
    endHostedBy(connection: Connection): void {
        const room = this.hostedBy(connection);
        if (room) this.end(room, 'host opened a new room');
        connection.leaveSeat();
    }

    /** Forgets every room without a word: clients restore theirs after a restart. */
    clear(): void {
        for (const room of this.#rooms.values()) this.#remove(room);
    }

    #remove(room: Room): void {
        clearTimeout(room.expiryTimer);
        clearTimeout(room.hostGraceTimer);
        for (const { connection } of room.knocks.values()) connection.leaveSeat();
        room.knocks.clear();
        if (this.#rooms.get(room.id) === room) this.#rooms.delete(room.id);
    }
}
