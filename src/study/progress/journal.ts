/** The journal of learning, as saved on this device; see journal-entries.ts. */
import { parseJson } from '../../shared/json.ts';
import { readStorage, writeStorage } from '../../shared/storage.ts';
import {
    type Achievements,
    MAX_SESSIONS,
    MAX_SNAPSHOTS,
    NO_ACHIEVEMENTS,
    parseAchievements,
    parseDay,
    parseSessions,
    parseSnapshots,
    type SessionEntry,
    type Snapshot,
} from './journal-entries.ts';

export const JOURNAL_KEYS = {
    snapshots: 'lernstandHistory',
    sessions: 'sessionHistory',
    achievements: 'achievements',
    examDate: 'examDate',
} as const;

interface JournalContent {
    readonly snapshots: readonly Snapshot[] | null;
    readonly sessions: readonly SessionEntry[] | null;
    readonly achievements: Achievements | null;
    readonly examDate: string | null;
}

/** What a round leaves in the journal. */
export interface RoundEntries {
    readonly session: SessionEntry;
    /** Null when none of its decks is saved any more. */
    readonly snapshot: Snapshot | null;
}

const isSameSession = (a: SessionEntry, b: SessionEntry): boolean => a.endedAt === b.endedAt;
const isSameSnapshot = (a: Snapshot, b: Snapshot): boolean =>
    a.date === b.date && a.attempted === b.attempted && a.overallPercent === b.overallPercent;

/** The list without its last entry that is the same. */
function withoutLast<T>(
    list: readonly T[],
    entry: T | null | undefined,
    isSame: (a: T, b: T) => boolean
): readonly T[] {
    if (!entry) return list;
    const index = list.findLastIndex((other) => isSame(other, entry));
    return index === -1 ? list : list.toSpliced(index, 1);
}

const read = (key: string): unknown => parseJson(readStorage(key) ?? '');

export class Journal {
    #snapshots: readonly Snapshot[] = [];
    #sessions: readonly SessionEntry[] = [];
    #achievements = NO_ACHIEVEMENTS;
    #examDate: string | null = null;
    /** What the running round has written so far. */
    #round: RoundEntries | null = null;

    get snapshots(): readonly Snapshot[] {
        return this.#snapshots;
    }

    get sessions(): readonly SessionEntry[] {
        return this.#sessions;
    }

    get achievements(): Achievements {
        return this.#achievements;
    }

    get examDate(): string | null {
        return this.#examDate;
    }

    load(): void {
        this.#snapshots = parseSnapshots(read(JOURNAL_KEYS.snapshots));
        this.#sessions = parseSessions(read(JOURNAL_KEYS.sessions));
        this.#achievements = parseAchievements(read(JOURNAL_KEYS.achievements));
        this.#examDate = parseDay(readStorage(JOURNAL_KEYS.examDate));
    }

    startRound(): void {
        this.#round = null;
    }

    /**
     * Brings the journal up to the last answer. A round has one line and one
     * snapshot, replaced with every answer: however the student leaves (back
     * button, closed tab, empty battery), the cards so far count.
     * @param entries - null takes the lines of the round out again
     */
    recordRound(entries: RoundEntries | null): void {
        const sessions = withoutLast(this.#sessions, this.#round?.session, isSameSession);
        const snapshots = withoutLast(this.#snapshots, this.#round?.snapshot, isSameSnapshot);
        const { session, snapshot } = entries ?? {};
        this.#sessions = [...sessions, ...(session ? [session] : [])].slice(-MAX_SESSIONS);
        this.#snapshots = [...snapshots, ...(snapshot ? [snapshot] : [])].slice(-MAX_SNAPSHOTS);
        this.#round = entries;
        this.#save();
    }

    setAchievements(achievements: Achievements): void {
        this.#achievements = achievements;
        this.#save();
    }

    setExamDate(day: string | null): void {
        this.#examDate = day;
        writeStorage(JOURNAL_KEYS.examDate, day ?? '');
    }

    /**
     * Takes over what a backup has.
     * @returns false when there is no room for it
     */
    restore({ snapshots, sessions, achievements, examDate }: Partial<JournalContent>): boolean {
        this.#snapshots = snapshots ?? this.#snapshots;
        this.#sessions = sessions ?? this.#sessions;
        this.#achievements = achievements ?? this.#achievements;
        if (examDate) this.setExamDate(examDate);
        return this.#save();
    }

    #save(): boolean {
        return [
            writeStorage(JOURNAL_KEYS.snapshots, JSON.stringify(this.#snapshots)),
            writeStorage(JOURNAL_KEYS.sessions, JSON.stringify(this.#sessions)),
            writeStorage(JOURNAL_KEYS.achievements, JSON.stringify(this.#achievements)),
        ].every(Boolean);
    }
}
