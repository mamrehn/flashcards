/** All decks and all progress in one file: to keep, or to take to another device. */
import type { Deck } from '../../deck/deck.ts';
import { parseSavedDecks, type SavedDecks } from '../../deck/saved-decks.ts';
import { isPlainObject, type JsonObject } from '../../shared/json.ts';
import type { StudyData } from '../study-data.ts';
import {
    type Achievements,
    localDay,
    parseAchievements,
    parseDay,
    parseSessions,
    parseSnapshots,
    type SessionEntry,
    type Snapshot,
} from '../progress/journal-entries.ts';
import { parseProgressMap, type ProgressMap } from '../progress/progress-store.ts';

export interface Backup {
    readonly decks: SavedDecks;
    /** Decks of the file that can't be used. */
    readonly droppedDecks: number;
    /** From here on null means: not in the file, so what is on the device stays. */
    readonly progress: ProgressMap | null;
    readonly snapshots: readonly Snapshot[] | null;
    readonly sessions: readonly SessionEntry[] | null;
    readonly achievements: Achievements | null;
    readonly examDate: string | null;
}

/** Tells a backup from a deck. */
export function isBackup(file: unknown): file is JsonObject {
    return (
        isPlainObject(file) &&
        typeof file['flashcardDecks'] === 'object' &&
        file['flashcardDecks'] !== null &&
        !file['cards']
    );
}

/** A backup is a file that gets handed around: only what is well-formed gets in. */
export function parseBackup(file: JsonObject): Backup {
    const given = isPlainObject(file['flashcardDecks']) ? file['flashcardDecks'] : {};
    const decks = Object.entries(parseSavedDecks(given)).filter(
        (entry: [string, Deck]) => entry[1].cards.length > 0
    );
    const { spacedRepetitionData, lernstandHistory, sessionHistory, achievements } = file;
    return {
        decks: Object.fromEntries(decks),
        droppedDecks: Object.keys(given).length - decks.length,
        progress: spacedRepetitionData ? parseProgressMap(spacedRepetitionData) : null,
        snapshots: lernstandHistory ? parseSnapshots(lernstandHistory) : null,
        sessions: sessionHistory ? parseSessions(sessionHistory) : null,
        achievements: achievements ? parseAchievements(achievements) : null,
        examDate: parseDay(file['examDate']),
    };
}

export interface BackupFile {
    readonly name: string;
    readonly content: string;
}

export function makeBackup({ decks, progress, journal }: StudyData): BackupFile {
    const now = new Date();
    const backup = {
        version: 1,
        exportDate: now.toISOString(),
        flashcardDecks: decks.all,
        spacedRepetitionData: progress.toJson(),
        lernstandHistory: journal.snapshots,
        sessionHistory: journal.sessions,
        achievements: journal.achievements,
        examDate: journal.examDate,
    };
    return {
        name: `lernkarten-backup-${localDay(now)}.json`,
        content: JSON.stringify(backup, null, 2),
    };
}

/** @returns false when there is no room for all of it */
export function restoreBackup({ decks, progress, journal }: StudyData, backup: Backup): boolean {
    return (
        decks.replaceAll(backup.decks) &&
        (backup.progress === null || progress.replaceAll(backup.progress)) &&
        journal.restore(backup)
    );
}
