/**
 * The journal of learning: a line for every round, the Lernstand after it, and
 * what was achieved.
 *
 * It can come from a backup file that someone was handed, and all of it ends up
 * on the page, so only well-formed values get in.
 *
 * @pure
 */
import { isPlainObject } from '../../shared/json.ts';

/** The Lernstand after a round. */
export interface Snapshot {
    /** Where the student is: 2026-12-24. */
    readonly date: string;
    readonly overallPercent: number;
    readonly attempted: number;
    readonly total: number;
    /** How many cards sit. */
    readonly masteredCount: number;
    readonly calibration: number | null;
    /** Only the decks that were practised. */
    readonly perDeck: Readonly<Record<string, number>>;
}

export interface SessionEntry {
    readonly endedAt: string;
    readonly deckNames: readonly string[];
    readonly cardsAnswered: number;
    /** Cards answered right; those partly right count in part. */
    readonly correct: number;
    /** In percent. */
    readonly avgScore: number;
    /** From 1 to 3; null when nobody was asked. */
    readonly avgConfidence: number | null;
}

export interface Achievements {
    /** Since when each deck is mastered. */
    readonly deckMastered: Readonly<Record<string, string>>;
    /** In percent. */
    readonly bestSessionScore: number;
}

export const MAX_SNAPSHOTS = 120;
export const MAX_SESSIONS = 50;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** @returns null for anything that is no day like 2026-12-24 */
export function parseDay(value: unknown): string | null {
    return typeof value === 'string' && ISO_DAY.test(value) ? value : null;
}

/**
 * The day where the student is. toISOString() has the day in Greenwich:
 * yesterday, for anyone studying after midnight.
 */
export function localDay(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

const finite = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
const percent = (value: unknown): number => Math.max(0, Math.min(100, finite(value)));
const count = (value: unknown): number => Math.max(0, Math.round(finite(value)));

/** The entries of an object whose values pass. */
function entriesWith<T>(
    value: unknown,
    isGood: (entry: unknown) => entry is T
): readonly (readonly [string, T])[] {
    return Object.entries(isPlainObject(value) ? value : {}).filter((entry): entry is [string, T] =>
        isGood(entry[1])
    );
}

const isNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string';

function parseSnapshot(raw: unknown): Snapshot | null {
    if (!isPlainObject(raw)) return null;
    const date = parseDay(raw['date']);
    if (date === null) return null;
    const { calibration } = raw;
    return {
        date,
        overallPercent: percent(raw['overallPercent']),
        attempted: count(raw['attempted']),
        total: count(raw['total']),
        masteredCount: count(raw['masteredCount']),
        calibration: typeof calibration === 'number' ? percent(calibration) : null,
        perDeck: Object.fromEntries(
            entriesWith(raw['perDeck'], isNumber).map(([deck, value]) => [deck, percent(value)])
        ),
    };
}

function parseSession(raw: unknown): SessionEntry | null {
    if (!isPlainObject(raw) || typeof raw['endedAt'] !== 'string') return null;
    const endedAt = new Date(raw['endedAt']);
    if (Number.isNaN(endedAt.getTime())) return null;
    const { deckNames, avgConfidence } = raw;
    return {
        endedAt: endedAt.toISOString(),
        deckNames: Array.isArray(deckNames) ? deckNames.filter((name) => isText(name)) : [],
        cardsAnswered: count(raw['cardsAnswered']),
        correct: Math.max(0, finite(raw['correct'])),
        avgScore: percent(raw['avgScore']),
        avgConfidence: isNumber(avgConfidence) ? Math.max(1, Math.min(3, avgConfidence)) : null,
    };
}

function parseList<T>(list: unknown, max: number, parse: (raw: unknown) => T | null): T[] {
    return Array.isArray(list)
        ? list
              .slice(-max)
              .map((raw) => parse(raw))
              .filter((entry): entry is T & {} => entry !== null)
        : [];
}

export const parseSnapshots = (list: unknown): Snapshot[] =>
    parseList(list, MAX_SNAPSHOTS, parseSnapshot);

export const parseSessions = (list: unknown): SessionEntry[] =>
    parseList(list, MAX_SESSIONS, parseSession);

export const NO_ACHIEVEMENTS: Achievements = { deckMastered: {}, bestSessionScore: 0 };

export function parseAchievements(raw: unknown): Achievements {
    if (!isPlainObject(raw)) return NO_ACHIEVEMENTS;
    return {
        deckMastered: Object.fromEntries(entriesWith(raw['deckMastered'], isText)),
        bestSessionScore: percent(raw['bestSessionScore']),
    };
}
