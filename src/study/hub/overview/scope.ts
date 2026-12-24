/**
 * Whose progress is shown: that of all decks, or of one topic.
 *
 * @pure
 */
import type { Topic } from '../../topics.ts';
import type { Snapshot } from '../../progress/journal-entries.ts';

export interface Scope {
    /** Null for everything. */
    readonly topic: Topic | null;
    readonly decks: readonly string[];
}

/** @param title - of a topic; one that is gone falls back to everything */
export function scopeOf(topics: readonly Topic[], title: string | null): Scope {
    const topic = topics.find((other) => other.title === title);
    return topic
        ? { topic, decks: topic.decks }
        : { topic: null, decks: topics.flatMap(({ decks }) => decks) };
}

/** The Lernstand on a day, in percent. */
export interface TrendPoint {
    /** Like 2026-12-24. */
    readonly date: string;
    readonly percent: number;
}

/** For a topic, the average of its decks counts. */
export function trendOf(snapshots: readonly Snapshot[], { topic }: Scope): TrendPoint[] {
    return snapshots.flatMap(({ date, overallPercent, perDeck }) => {
        if (!topic) return [{ date, percent: overallPercent }];
        const values = topic.decks
            .map((name) => perDeck[name])
            .filter((percent) => percent !== undefined);
        if (values.length === 0) return [];
        const sum = values.reduce((total, percent) => total + percent, 0);
        return [{ date, percent: Math.round(sum / values.length) }];
    });
}
