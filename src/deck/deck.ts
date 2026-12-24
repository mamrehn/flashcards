/** A deck: its cards and what it is about. */
import { isPlainObject, trimmedText } from '../shared/json.ts';
import type { Card } from './card.ts';

/** All of it is optional and written by the author of the deck. */
export interface DeckMeta {
    /** The topic. Several files with the same name are one topic. */
    readonly name?: string;
    readonly institution?: string;
    readonly program?: string;
    readonly subject?: string;
    readonly gradeLevel?: string;
    readonly learningUnit?: string;
    readonly description?: string;
    readonly author?: string;
}

export interface Deck {
    readonly cards: readonly Card[];
    readonly meta?: DeckMeta;
}

const META_FIELDS = [
    'name',
    'institution',
    'program',
    'subject',
    'gradeLevel',
    'learningUnit',
    'description',
    'author',
] as const satisfies readonly (keyof DeckMeta)[];

/** @returns null when there is nothing usable in it */
export function parseDeckMeta(value: unknown): DeckMeta | null {
    if (!isPlainObject(value)) return null;
    const fields = META_FIELDS.map((field) => [field, trimmedText(value[field])] as const);
    const given = fields.filter(([, text]) => text !== undefined);
    return given.length > 0 ? Object.fromEntries(given) : null;
}
