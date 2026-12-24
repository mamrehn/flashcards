/**
 * The music a class can vote for.
 *
 * @pure
 */
import type { MusicChoice, MusicThemeId } from '../../server/src/protocol.ts';

/** Each id is a folder in audio/themes/. */
export const MUSIC_THEMES: readonly { readonly id: MusicThemeId; readonly label: string }[] = [
    { id: 'arcade', label: 'Arcade' },
    { id: 'cinematic', label: 'Cinematic' },
    { id: 'modern_minimal', label: 'Minimal' },
    { id: 'classical', label: 'Klassik' },
    { id: 'lofi', label: 'LoFi' },
];

export const MUSIC_CHOICES: readonly { readonly id: MusicChoice; readonly label: string }[] = [
    ...MUSIC_THEMES,
    { id: 'none', label: 'Keine Musik' },
];

export function isMusicChoice(id: unknown): id is MusicChoice {
    return MUSIC_CHOICES.some((choice) => choice.id === id);
}
