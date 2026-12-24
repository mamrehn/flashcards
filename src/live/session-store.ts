/** Remembers the running room, so a reload comes back into it. */
import { isPlainObject, parseJson } from '../shared/json.ts';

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

// Looked up late: in private mode the access itself can throw.
const tab = (): Storage => sessionStorage;
const browser = (): Storage => localStorage;

/**
 * Each tab keeps its own session (sessionStorage); a new tab falls back to the
 * last one of the browser (localStorage). A host who joins the own room in a
 * second tab to try it out keeps the host session that way.
 *
 * In private mode there may be no storage at all: playing works, only a reload
 * loses the seat.
 */
export function createSessionStore({ key, maxAgeMs }: SessionStoreOptions): SessionStore {
    const read = (storage: () => Storage): LiveSession | null => {
        try {
            const saved = parseJson(storage().getItem(key) ?? '');
            if (!isPlainObject(saved)) return null;
            if (Date.now() - Number(saved['ts']) <= maxAgeMs) return toSession(saved);
            storage().removeItem(key);
        } catch {
            /* private mode */
        }
        return null;
    };

    return {
        load: () => read(tab) ?? read(browser),
        save(session) {
            const data = JSON.stringify({ ...session, ts: Date.now() });
            try {
                tab().setItem(key, data);
                if (session.role === 'host' || read(browser)?.role !== 'host') {
                    browser().setItem(key, data);
                }
            } catch {
                /* private mode */
            }
        },
        clear() {
            const own = read(tab);
            const last = read(browser);
            const isLast = !own || (own.role === last?.role && own.roomId === last.roomId);
            try {
                tab().removeItem(key);
                if (isLast) browser().removeItem(key);
            } catch {
                /* private mode */
            }
        },
    };
}
