/** Turns the roster of a class into a deck of faces and names. */
import type { IdentifyMode, IdentifySet } from '../../src/deck/card.ts';
import type { DeckMeta } from '../../src/deck/deck.ts';
import { isPlainObject, trimmedText } from '../../src/shared/json.ts';

/** An identify card as deck files write it: the shared `set` is not repeated. */
interface RosterCard {
    readonly type: 'identify';
    readonly media: string | null;
    readonly labels: Readonly<Record<string, string>>;
    readonly categories: readonly string[];
}

export interface RosterDeck {
    readonly meta: DeckMeta;
    readonly set: IdentifySet;
    readonly cards: readonly RosterCard[];
}

/**
 * From easy to hard: pick a name or a face, type the first name for the last,
 * type the whole name.
 */
const MODES: readonly IdentifyMode[] = ['recall', 'recallPart', 'pickLabel', 'pickMedia'];

const IMAGE = /^data:(image\/[\d+.a-z-]+)(?:;[^,]*)?;base64,(.+)$/i;

/**
 * Only a real picture becomes the face of a card. Some exports add a
 * `charset=…`, which means nothing for a picture and is dropped.
 */
function readImage(source: unknown): string | null {
    const [, type, data] = typeof source === 'string' ? (IMAGE.exec(source) ?? []) : [];
    return type && data ? `data:${type};base64,${data}` : null;
}

/** @returns null for an entry without a name */
function rosterCard(student: unknown, className: string): RosterCard | null {
    if (!isPlainObject(student)) return null;
    const firstName = trimmedText(student['firstName']);
    const lastName = trimmedText(student['lastName']);
    if (firstName === undefined && lastName === undefined) return null;
    return {
        type: 'identify',
        // Without a photo the name still serves as a distractor for the others.
        media: readImage(student['image']),
        labels: {
            ...(firstName !== undefined && { firstName }),
            ...(lastName !== undefined && { lastName }),
        },
        categories: [className],
    };
}

/** @param roster - as WebUntis exports it: { className, students: [{ firstName, lastName, image }] } */
export function rosterDeck(roster: unknown): RosterDeck {
    const { className, students } = isPlainObject(roster) ? roster : {};
    const name = trimmedText(className) ?? 'Klasse';
    return {
        meta: {
            name,
            subject: 'Personen',
            description: `Gesichter und Namen der Klasse ${name} lernen.`,
            author: 'students-to-identify-deck',
        },
        set: {
            prompt: 'Wie heißt diese Person?',
            labelParts: ['firstName', 'lastName'],
            accept: 'anyPart',
            modes: MODES,
            distractors: 2,
            mediaKind: 'image',
        },
        cards: (Array.isArray(students) ? students : [])
            .map((student: unknown) => rosterCard(student, name))
            .filter((card) => card !== null),
    };
}
