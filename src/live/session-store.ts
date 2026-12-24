/** Remembers the running room, so a reload comes back into it. */
import { isPlainObject } from '../shared/json.ts';
import { browserStorage, tabStorage } from '../shared/storage.ts';

export type Role = 'host' | 'player';

export interface LiveSession {
    readonly role: Role;
    readonly roomId: string;
    readonly sessionId: string;
    /** The player's name; the host has none. */
    readonly name: string | null;
}

export interface SessionStore {
    readonly load: () => LiveSession | null;
    readonly save: (session: LiveSession) => void;
    readonly clear: () => void;
}

interface SessionStoreOptions {
    readonly key: string;
    /** Older entries are dropped. */
    readonly maxAgeMs: number;
}

function toSession(value: unknown): LiveSession | null {
    if (!isPlainObject(value)) return null;
    const { role, roomId, sessionId, name } = value;
    if (role !== 'host' && role !== 'player') return null;
    if (typeof roomId !== 'string' || typeof sessionId !== 'string') return null;
    return { role, roomId, sessionId, name: typeof name === 'string' ? name : null };
}

/**
 * Each tab keeps its own session; a new tab falls back to the last one of the
 * browser. A host who joins the own room in a
 * second tab to try it out keeps the host session that way.
 *
 * In private mode there may be no storage at all: playing works, only a reload
 * loses the seat.
 */
export function createSessionStore({ key, maxAgeMs }: SessionStoreOptions): SessionStore {
    const read = (storage: typeof tabStorage): LiveSession | null => {
        const saved = storage.readJson(key);
        if (!isPlainObject(saved)) return null;
        if (Date.now() - Number(saved['ts']) <= maxAgeMs) return toSession(saved);
        storage.remove(key);
        return null;
    };

    return {
        load: () => read(tabStorage) ?? read(browserStorage),
        save(session) {
            const data = { ...session, ts: Date.now() };
            tabStorage.writeJson(key, data);
            if (session.role === 'host' || read(browserStorage)?.role !== 'host') {
                browserStorage.writeJson(key, data);
            }
        },
        clear() {
            const own = read(tabStorage);
            const last = read(browserStorage);
            const isLast = !own || (own.role === last?.role && own.roomId === last.roomId);
            tabStorage.remove(key);
            if (isLast) browserStorage.remove(key);
        },
    };
}
