import { createSessionStore } from '../live/session-store.ts';

/** The room this browser belongs to. The relay keeps a room for two hours at most. */
export const activeSession = createSessionStore({
    key: 'quiz_active_session',
    maxAgeMs: 2 * 60 * 60 * 1000,
});
