/**
 * The figure of a player: a person and, for those who like, a job. As text it
 * is one emoji: 🧑 and 🚀 joined are 🧑‍🚀.
 *
 * @pure
 */
export interface FigurePart {
    readonly id: string;
    readonly emoji: string;
    readonly label: string;
}

export interface Avatar {
    /** The id of one of the PEOPLE. */
    readonly person: string;
    /** The id of one of the JOBS. */
    readonly job: string | null;
}

export const PEOPLE: readonly FigurePart[] = [
    { id: 'woman', emoji: '👩', label: 'Frau' },
    { id: 'person', emoji: '🧑', label: 'Person' },
    { id: 'man', emoji: '👨', label: 'Mann' },
];

/** Every one of them has an emoji of its own together with each of the PEOPLE. */
export const JOBS: readonly FigurePart[] = [
    { id: 'rocket', emoji: '🚀', label: 'Astronaut*in' },
    { id: 'firetruck', emoji: '🚒', label: 'Feuerwehr' },
    { id: 'plane', emoji: '✈️', label: 'Pilot*in' },
    { id: 'microscope', emoji: '🔬', label: 'Forscher*in' },
    { id: 'palette', emoji: '🎨', label: 'Kunst' },
    { id: 'mic', emoji: '🎤', label: 'Gesang' },
    { id: 'cooking', emoji: '🍳', label: 'Kochen' },
    { id: 'medical', emoji: '⚕️', label: 'Medizin' },
    { id: 'justice', emoji: '⚖️', label: 'Justiz' },
    { id: 'farm', emoji: '🌾', label: 'Landwirtschaft' },
    { id: 'wrench', emoji: '🔧', label: 'Mechanik' },
    { id: 'computer', emoji: '💻', label: 'Computer' },
    { id: 'factory', emoji: '🏭', label: 'Fabrik' },
    { id: 'office', emoji: '💼', label: 'Büro' },
    { id: 'baby', emoji: '🍼', label: 'Pflege' },
];

export const DEFAULT_AVATAR: Avatar = { person: 'person', job: null };

/** Shown for a player whose figure is not known. */
export const DEFAULT_FIGURE = '🧑';

/** Zero-width joiner: makes one emoji of two. */
const JOINER = '\u{200D}';

function emojiOf(parts: readonly FigurePart[], id: string | null): string | undefined {
    return parts.find((part) => part.id === id)?.emoji;
}

export function avatarEmoji({ person, job }: Avatar): string {
    const figure = emojiOf(PEOPLE, person) ?? DEFAULT_FIGURE;
    const sign = emojiOf(JOBS, job);
    return sign === undefined ? figure : figure + JOINER + sign;
}

/** @returns null for anything that this app did not put together */
export function parseAvatar(emoji: string): Avatar | null {
    const [figure, sign, ...rest] = emoji.split(JOINER);
    const person = PEOPLE.find((part) => part.emoji === figure)?.id;
    const job = JOBS.find((part) => part.emoji === sign)?.id ?? null;
    const isKnown = sign === undefined || job !== null;
    return person !== undefined && isKnown && rest.length === 0 ? { person, job } : null;
}
