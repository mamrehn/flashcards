const MAX_CHARS = 50;

// Emoji and their glue characters (ZWJ, variation selectors, skin tones, flags,
// keycaps, tag sequences). Names are plain text; emoji belong in the avatar.
const EMOJI =
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{200D}|\u{FE0E}|\u{FE0F}|\u{20E3}|[\u{E0020}-\u{E007F}]/gu;

/**
 * Cleans a player's name for quiz and poll. Keeps letters and digits of any
 * script (so "Ayşe", "Łukasz", "Nguyễn" survive) plus spaces and `' ’ - _ .`;
 * drops emoji, symbols, control and bidi characters, and caps stacked combining
 * marks. Mirrors sanitizeName in server/src/sanitize.ts, so players see the
 * same name before and after joining.
 * @returns the cleaned name, '' when nothing usable is left
 */
export function sanitizePlayerName(name: string): string {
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
    return Array.from(cleaned).slice(0, MAX_CHARS).join('').trim();
}
