/** Cleans what players and hosts send before it is stored or relayed. */
import {
    asString,
    isFiniteNumber,
    isIntegerBetween,
    isPlainObject,
    type Unchecked,
} from './json.ts';
import {
    MAX_ANSWER_INDICES,
    MAX_COUNTER,
    MAX_OPTION_CHARS,
    MAX_OPTIONS_PER_QUESTION,
} from './limits.ts';
import type { LeaderboardEntry, MatchingLayout, Place, TeamResult } from './protocol.ts';

/** Shown for a player whose name has nothing usable left. */
export const FALLBACK_NAME = 'Spieler';
const NAME_MAX_CHARS = 50;
const MAX_CATEGORIES = 30;
const MAX_CATEGORY_CHARS = 60;

const ZERO_WIDTH_JOINER = '\u{200D}';

/**
 * Avatar whitelist — mirrors src/quiz/avatar.ts. Free-form avatars would be an
 * 8-character side channel around the teacher's name censoring, so anything
 * outside the curated grid is dropped.
 */
const AVATAR_BASES = ['\u{1F469}', '\u{1F9D1}', '\u{1F468}'];
const AVATAR_ACCESSORIES = [
    '\u{1F680}',
    '\u{1F692}',
    '\u{2708}\u{FE0F}',
    '\u{1F52C}',
    '\u{1F3A8}',
    '\u{1F3A4}',
    '\u{1F373}',
    '\u{2695}\u{FE0F}',
    '\u{2696}\u{FE0F}',
    '\u{1F33E}',
    '\u{1F527}',
    '\u{1F4BB}',
    '\u{1F3ED}',
    '\u{1F4BC}',
    '\u{1F37C}',
];
const VALID_AVATARS: ReadonlySet<string> = new Set(
    AVATAR_BASES.flatMap((base) => [
        base,
        ...AVATAR_ACCESSORIES.map((accessory) => `${base}${ZERO_WIDTH_JOINER}${accessory}`),
    ])
);

/** A curated avatar, or '' for anything else. */
export function sanitizeAvatar(avatar: unknown): string {
    return typeof avatar === 'string' && VALID_AVATARS.has(avatar) ? avatar : '';
}

/**
 * Emoji and their glue characters (ZWJ, variation selectors, skin tones, flags,
 * keycaps, tag sequences). Names are plain text; emoji live in the avatar.
 */
const EMOJI =
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{200D}|\u{FE0E}|\u{FE0F}|\u{20E3}|[\u{E0020}-\u{E007F}]/gu;

/**
 * Letters and digits of any script (so "Ayşe", "Łukasz", "Nguyễn" survive),
 * plus spaces and `' ’ - _ .`. Emoji, symbols, control and bidi characters
 * are removed; runs of stacked combining marks ("Zalgo") are capped.
 * Mirrors sanitizePlayerName in src/shared/player-name.ts.
 * @returns the cleaned name, '' when nothing usable is left
 */
export function sanitizeName(name: unknown): string {
    if (typeof name !== 'string') return '';
    const cleaned = name
        .slice(0, 500)
        .normalize('NFC')
        .replaceAll(EMOJI, '')
        .replaceAll(/[^\p{L}\p{M}\p{N}\s'’\-_.]/gu, '')
        .replaceAll(/(\p{M}{2})\p{M}+/gu, '$1')
        .replaceAll(/\s+/g, ' ')
        .trim();
    // By code point, so no letter outside the BMP is cut in half.
    // eslint-disable-next-line unicorn/prefer-spread -- no-misused-spread forbids spreading text
    return Array.from(cleaned).slice(0, NAME_MAX_CHARS).join('').trim();
}

/** The distinct topics of a question or deck. */
export function sanitizeCategories(categories: unknown): string[] {
    if (!Array.isArray(categories)) return [];
    const kept = new Set<string>();
    for (const category of categories) {
        const cleaned = typeof category === 'string' ? category.trim() : '';
        if (cleaned) kept.add(cleaned.slice(0, MAX_CATEGORY_CHARS));
        if (kept.size >= MAX_CATEGORIES) break;
    }
    return [...kept];
}

/** Integer option indices. */
export function sanitizeIndexList(list: unknown): number[] {
    return Array.isArray(list)
        ? list
              .slice(0, MAX_OPTIONS_PER_QUESTION)
              .filter((index) => isIntegerBetween(index, 0, MAX_OPTIONS_PER_QUESTION - 1))
        : [];
}

/**
 * The layout of a matching round, or null when it does not fit its options.
 * An answer is a flat [term, assignment, …] list, so it has at most half as
 * many pairs as an answer may have numbers.
 */
export function sanitizeMatching(matching: unknown, optionCount: number): MatchingLayout | null {
    if (!isPlainObject(matching)) return null;
    const { left, pairs, reuseLeft, reuseRight }: Unchecked<MatchingLayout> = matching;
    const fits =
        isIntegerBetween(left, 1, optionCount - 1) &&
        isIntegerBetween(pairs, 1, MAX_ANSWER_INDICES / 2);
    return fits
        ? {
              left,
              pairs,
              reuseLeft: reuseLeft === true,
              reuseRight: reuseRight === true,
          }
        : null;
}

/**
 * Poll results: the options with their points. The quiz sends no ranking (each
 * player only gets their own place, see sanitizePlace).
 */
export function sanitizeLeaderboard(list: unknown): LeaderboardEntry[] | null {
    if (!Array.isArray(list)) return null;
    return list.slice(0, MAX_OPTIONS_PER_QUESTION).map((entry: unknown) => {
        const { name, score }: Unchecked<LeaderboardEntry> = isPlainObject(entry) ? entry : {};
        return {
            // Poll results carry option labels here.
            name: asString(name, MAX_OPTION_CHARS) || FALLBACK_NAME,
            score: isFiniteNumber(score) ? score : 0,
        };
    });
}

export function sanitizePlace(value: unknown): Place | null {
    if (!isPlainObject(value)) return null;
    const { rank, up }: Unchecked<Place> = value;
    if (!isIntegerBetween(rank, 1, MAX_COUNTER)) return null;
    return { rank, up: isIntegerBetween(up, 1, Infinity) ? Math.min(up, MAX_COUNTER) : 0 };
}

const isPercent = (value: unknown): value is number => isIntegerBetween(value, 0, 100);

export function sanitizeTeam(value: unknown): TeamResult | null {
    if (!isPlainObject(value)) return null;
    const { percent, goal }: Unchecked<TeamResult> = value;
    return isPercent(percent) ? { percent, goal: isPercent(goal) ? goal : null } : null;
}
