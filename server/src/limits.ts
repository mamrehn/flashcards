/** How much a client may ask for. */

export const MAX_PLAYERS_PER_ROOM = 240;
/** Knock requests waiting on the host while a room is locked. */
export const MAX_PENDING_JOINS = 50;

/**
 * Per-question options ceiling. Quiz questions use ~4 options; polls in
 * "source: players" mode encode every connected name as an option (plus a
 * metadata sentinel in slot 0), so this must cover MAX_PLAYERS_PER_ROOM + 1.
 */
export const MAX_OPTIONS_PER_QUESTION = 250;
export const MAX_OPTION_CHARS = 500;
export const MAX_QUESTION_CHARS = 4000;
/**
 * Question duration ceiling in seconds. Quizzes stay within 5–80 s (host-side
 * validation); polls may run longer, and `0` means "no timer — the host ends
 * the vote manually".
 */
export const MAX_DURATION_SEC = 600;
export const DEFAULT_DURATION_SEC = 30;
/** Numbers in one answer: option indices, or 10 matching pairs. */
export const MAX_ANSWER_INDICES = 20;
/** Ceiling for relayed counters (question index, rank, …). */
export const MAX_COUNTER = 10_000;

export const MAX_MESSAGE_BYTES = 64 * 1024;

const HOUR_MS = 60 * 60 * 1000;
/**
 * Fixed from the opening on, not from the last action: the privacy page promises
 * that a room is forgotten after 2 hours in any case. Tests shorten it.
 */
export const ROOM_MAX_AGE_MS = Number(process.env['ROOM_MAX_AGE_MS']) || 2 * HOUR_MS;
/** How long a room waits for a host whose connection is gone. */
export const HOST_GRACE_MS = 5 * 60 * 1000;
/** At most one restored room per connection in this time. */
export const RESTORE_INTERVAL_MS = 5000;
