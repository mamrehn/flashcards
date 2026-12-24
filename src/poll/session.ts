import { createSessionStore } from '../live/session-store.ts';

/**
 * The room this browser belongs to. The relay keeps a room for two hours at
 * most; this only clears away what was never picked up again.
 */
export const activeSession = createSessionStore({
    key: 'poll_active_session',
    maxAgeMs: 24 * 60 * 60 * 1000,
});
