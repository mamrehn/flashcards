/**
 * Keeps the own results for this tab, so a reload does not lose them. Nothing
 * of it is sent.
 */
import { isPlainObject, parseJson } from '../../shared/json.ts';
import type { OwnRound } from './own-rounds.ts';

const KEY = 'quiz_player_history';

export class History {
    #roomId = '';
    #rounds: readonly OwnRound[] = [];

    get rounds(): readonly OwnRound[] {
        return this.#rounds;
    }

    /** Takes up what this tab has kept of the room. */
    open(roomId: string): void {
        this.#roomId = roomId;
        try {
            const saved = parseJson(sessionStorage.getItem(KEY) ?? '');
            const isOfRoom = isPlainObject(saved) && saved['roomId'] === roomId;
            // Written by this app, in this tab.
            this.#rounds = isOfRoom ? (saved['rounds'] as OwnRound[]) : [];
        } catch {
            this.#rounds = []; // private mode
        }
    }

    add(round: OwnRound): void {
        this.#rounds = [...this.#rounds.filter(({ index }) => index !== round.index), round];
        try {
            const kept = { roomId: this.#roomId, rounds: this.#rounds };
            sessionStorage.setItem(KEY, JSON.stringify(kept));
        } catch {
            /* private mode */
        }
    }

    clear(): void {
        this.#rounds = [];
    }
}
