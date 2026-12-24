/**
 * Lets cards from files and storage into the app.
 *
 * Hand-written decks hold numbers where the app works with text ("answer": 42,
 * "categories": [2024]), or one category without the brackets. That is tidied
 * up here; a card that can't be used is left out and never costs the rest of
 * its deck.
 */
import { isPlainObject, type JsonObject } from '../shared/json.ts';
import {
    canonicalLabel,
    type Card,
    type ChoiceCard,
    type IdentifyCard,
    type IdentifyMode,
    type IdentifySet,
    type MatchingCard,
    type MatchingPair,
    type TextCard,
} from './card.ts';

const IDENTIFY_MODES: readonly IdentifyMode[] = ['recall', 'recallPart', 'pickLabel', 'pickMedia'];

const IDENTIFY_DEFAULTS: IdentifySet = {
    prompt: 'Worum handelt es sich?',
    labelParts: ['name'],
    accept: 'anyPart',
    modes: IDENTIFY_MODES,
    distractors: 2,
    mediaKind: 'image',
};

const MIN_PAIRS = 2;

/** Numbers and booleans as text, too; undefined for anything else. */
function textOf(value: unknown): string | undefined {
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return typeof value === 'string' ? value : undefined;
}

function textsOf(value: unknown): string[] {
    const list: readonly unknown[] = Array.isArray(value) ? value : [value];
    return list.map((entry) => textOf(entry)).filter((text) => text !== undefined);
}

/** The fields without those that are undefined, so stored decks stay small. */
function withoutGaps<T extends object>(fields: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
    return Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined)
    ) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

function commonFields(raw: JsonObject): Omit<TextCard, 'question' | 'answer'> {
    const { categories, explanation, code, codeLanguage, accept } = raw;
    return withoutGaps({
        categories:
            categories === undefined
                ? undefined
                : textsOf(categories).filter((category) => category.trim() !== ''),
        explanation: textOf(explanation),
        code: typeof code === 'string' ? code : undefined,
        codeLanguage: typeof codeLanguage === 'string' ? codeLanguage : undefined,
        accept: Array.isArray(accept)
            ? accept.filter((entry): entry is string => typeof entry === 'string')
            : undefined,
    });
}

/**
 * Guards a picture before it becomes an <img src>. Allowed is exactly what the
 * page's CSP (`img-src 'self' data:`) loads: inline images and paths inside the
 * app, e.g. `decks/media/berlin.webp`. Pictures from other sites would stay
 * blank and send every student's IP address there.
 */
export function isSafeMediaSource(source: string): boolean {
    const isInline = /^data:image\/[\d+.a-z-]+;base64,/i.test(source);
    const isImagePath = /^[\w%./-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(source);
    const staysInside = !source.startsWith('/') && !source.split('/').includes('..');
    return isInline || (isImagePath && staysInside);
}

function parseIdentifySet(value: unknown): IdentifySet {
    if (!isPlainObject(value)) return IDENTIFY_DEFAULTS;
    const { prompt, labelParts, accept, modes, distractors, mediaKind } = value;
    const known = Array.isArray(modes) ? IDENTIFY_MODES.filter((mode) => modes.includes(mode)) : [];
    return {
        prompt: typeof prompt === 'string' ? prompt : IDENTIFY_DEFAULTS.prompt,
        labelParts: Array.isArray(labelParts) ? textsOf(labelParts) : IDENTIFY_DEFAULTS.labelParts,
        accept: accept === 'full' || accept === 'allParts' ? accept : IDENTIFY_DEFAULTS.accept,
        modes: known.length > 0 ? known : IDENTIFY_DEFAULTS.modes,
        distractors: typeof distractors === 'number' ? distractors : IDENTIFY_DEFAULTS.distractors,
        mediaKind: typeof mediaKind === 'string' ? mediaKind : IDENTIFY_DEFAULTS.mediaKind,
    };
}

/** @param set - the `set` block of the deck file; stored cards carry their own */
function parseIdentifyCard(raw: JsonObject, set: unknown): IdentifyCard | null {
    const labels = Object.fromEntries(
        Object.entries(isPlainObject(raw['labels']) ? raw['labels'] : {}).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
    );
    const media = raw['media'] ?? null;
    if (media !== null && (typeof media !== 'string' || !isSafeMediaSource(media))) return null;
    if (Object.values(labels).every((label) => label.trim() === '')) return null;

    const identify = parseIdentifySet(set ?? raw['identify']);
    const named = { labels, identify, question: textOf(raw['question']) ?? '' };
    // The name is the key of the card's progress, like the question of the others.
    const question = named.question || canonicalLabel(named);
    return question
        ? { type: 'identify', ...commonFields(raw), question, labels, media, identify }
        : null;
}

function parsePair(raw: unknown): MatchingPair | null {
    if (!isPlainObject(raw)) return null;
    const right = textOf(raw['right']);
    const left = raw['left'] ?? null;
    if (right === undefined) return null;
    if (left === null) return { left, right };
    const term = textOf(left);
    return term === undefined ? null : { left: term, right };
}

function parseMatching(raw: JsonObject): Pick<MatchingCard, 'pairs'> | null {
    if (!Array.isArray(raw['pairs']) || raw['pairs'].length < MIN_PAIRS) return null;
    const pairs = raw['pairs'].map((pair) => parsePair(pair)).filter((pair) => pair !== null);
    return pairs.length === raw['pairs'].length ? { pairs } : null;
}

function parseChoice(
    raw: JsonObject
): Pick<ChoiceCard, 'options' | 'correct' | 'explanations'> | null {
    if (!Array.isArray(raw['options']) || !Array.isArray(raw['correct'])) return null;
    const options = textsOf(raw['options']);
    const isOption = (index: unknown): index is number =>
        Number.isSafeInteger(index) && options[index as number] !== undefined;
    const correct = [...new Set(raw['correct'])];
    if (options.length !== raw['options'].length || correct.length === 0) return null;
    if (correct.some((index) => !isOption(index))) return null;

    const { explanations } = raw;
    if (typeof explanations !== 'object' || explanations === null) return { options, correct };
    const texts = Object.entries(explanations)
        .map(([index, text]) => [index, textOf(text)] as const)
        .filter((entry): entry is [string, string] => Boolean(entry[1]));
    return { options, correct, explanations: Object.fromEntries(texts) };
}

const isType = (raw: JsonObject, ...names: readonly string[]): boolean =>
    typeof raw['type'] === 'string' && names.includes(raw['type'].toLowerCase());

function isIdentify(raw: JsonObject): boolean {
    if (isType(raw, 'identify')) return true;
    if (isType(raw, 'mc', 'matching', 'text', 'freetext', 'free_text')) return false;
    return (
        !Array.isArray(raw['pairs']) && Boolean(raw['labels']) && typeof raw['media'] === 'string'
    );
}

/**
 * One card, or null when it can't be used. An explicit `type` decides between
 * several possible readings; without one the shape does (older decks have none).
 */
function parseCard(raw: unknown, set?: unknown): Card | null {
    if (!isPlainObject(raw)) return null;
    if (isIdentify(raw)) return parseIdentifyCard(raw, set);
    const question = textOf(raw['question']);
    if (!question) return null;

    const base = { question, ...commonFields(raw) };
    const answer = textOf(raw['answer']);
    const text = answer ? { ...base, answer } : null;
    if (text && isType(raw, 'text', 'freetext', 'free_text')) return text;
    const readings = isType(raw, 'mc')
        ? [parseChoice(raw), parseMatching(raw)]
        : [parseMatching(raw), parseChoice(raw)];
    const reading = readings.find((found) => found !== null);
    return reading ? { ...base, ...reading } : text;
}

/**
 * Collapses cards with the same question, keeping the last one in the place of
 * the first. A card's progress is stored under its question, so two of them
 * would share it.
 */
function withoutDuplicates(cards: readonly Card[]): Card[] {
    return [...new Map(cards.map((card) => [card.question, card])).values()];
}

/** The usable cards of a deck file: `{ meta?, set?, cards }`. */
export function parseDeckCards(file: unknown): Card[] {
    if (!isPlainObject(file) || !Array.isArray(file['cards'])) return [];
    const set = isPlainObject(file['set']) ? file['set'] : {};
    return withoutDuplicates(
        file['cards'].map((raw) => parseCard(raw, set)).filter((card) => card !== null)
    );
}

/**
 * An older version of the app also saved pictures from other sites. Without
 * them the card stays, as a name that is not asked.
 */
function withSafeMedia(raw: unknown): unknown {
    if (!isPlainObject(raw) || typeof raw['media'] !== 'string') return raw;
    return isSafeMediaSource(raw['media']) ? raw : { ...raw, media: null };
}

/** The usable cards of a deck that this app saved, on this device or in a backup. */
export function parseStoredCards(cards: readonly unknown[]): Card[] {
    return withoutDuplicates(
        cards.map((raw) => parseCard(withSafeMedia(raw))).filter((card) => card !== null)
    );
}
