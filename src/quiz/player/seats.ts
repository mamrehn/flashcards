/**
 * Remembers the seat of this browser in every room, so joining again with the
 * same code leads back to the points instead of to a second player.
 */
import { isPlainObject } from '../../shared/json.ts';
import { browserStorage } from '../../shared/storage.ts';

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
    browserStorage.writeJson(keyOf(roomId), seat);
}

/** @returns null for someone new; without storage that is everyone */
export function loadSeat(roomId: string): Required<Seat> | null {
    const saved = browserStorage.readJson(keyOf(roomId));
    if (!isPlainObject(saved)) return null;
    const { playerId, playerName, timestamp } = saved;
    if (Date.now() - Number(timestamp) > MAX_AGE_MS) {
        browserStorage.remove(keyOf(roomId));
        return null;
    }
    return typeof playerId === 'string' && typeof playerName === 'string'
        ? { roomId, sessionId: playerId, name: playerName }
        : null;
}
