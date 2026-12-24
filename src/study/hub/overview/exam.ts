/**
 * How long until the exam.
 *
 * @pure
 */
const MS_PER_DAY = 86_400_000;

/**
 * Days in the calendar, not spans of 24 hours: those said "noch 1 Tag" on the
 * day of the exam itself.
 * @param day - like 2026-12-24
 * @returns 0 for today, 1 for tomorrow, negative for the past
 */
export function daysUntil(day: string, now: Date): number {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((Date.parse(day) - today) / MS_PER_DAY);
}
