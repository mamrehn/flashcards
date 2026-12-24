/**
 * Remembers the seat of this browser in every room, so joining again with the
 * same code leads back to the points instead of to a second player.
 */
import { isPlainObject, parseJson } from '../../shared/json.ts';

export interface Seat {
    readonly roomId: string;
    readonly name: string;
    /** Missing until the relay has let us in for the first time. */
    readonly sessionId?: string;
}

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const keyOf = (roomId: string): string => `quiz_player_${roomId}`;

export function saveSeat({ roomId, name, sessionId }: Required<Seat>): void {
    const seat = { playerId: sessionId, playerName: name, timestamp: Date.now() };
    try {
        localStorage.setItem(keyOf(roomId), JSON.stringify(seat));
    } catch {
        /* private mode: playing works, only a reload loses the seat */
    }
}

export function loadSeat(roomId: string): Required<Seat> | null {
    try {
        const saved = parseJson(localStorage.getItem(keyOf(roomId)) ?? '');
        if (!isPlainObject(saved)) return null;
        const { playerId, playerName, timestamp } = saved;
        if (Date.now() - Number(timestamp) > MAX_AGE_MS) localStorage.removeItem(keyOf(roomId));
        else if (typeof playerId === 'string' && typeof playerName === 'string') {
            return { roomId, sessionId: playerId, name: playerName };
        }
    } catch {
        /* private mode: join as someone new */
    }
    return null;
}
