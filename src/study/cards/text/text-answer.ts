/**
 * Compares what a student wrote with the answer of a card.
 *
 * @pure
 */
import type { TextCard } from '../../../deck/card.ts';

const PUNCTUATION = '.,;:!?';

/**
 * Forgiving about what is no mistake: "Berlin." and "der  Bundestag " are the
 * same as "berlin" and "Der Bundestag".
 */
export function normalizeAnswer(text: string): string {
    const plain = text.trim().toLowerCase().replaceAll(/\s+/g, ' ');
    let end = plain.length;
    while (end > 0 && PUNCTUATION.includes(plain.charAt(end - 1))) end--;
    return plain.slice(0, end).trim();
}

/** Whether it is one of these answers. Nothing written is never right. */
export function isAnswer(text: string, answers: readonly string[]): boolean {
    const given = answers.filter((answer) => answer.trim() !== '');
    return (
        text.trim() !== '' &&
        given.some((answer) => normalizeAnswer(answer) === normalizeAnswer(text))
    );
}

/** The answer of the card, and others that are right too. */
export function answersOf({ answer, accept = [] }: Pick<TextCard, 'answer' | 'accept'>): string[] {
    return [answer, ...accept];
}

/** They would light up in almost any answer. */
const FILLER_WORDS = new Set(
    `der die das den dem des ein eine einer eines einem einen und oder mit von zu zum zur im in am
    an auf aus bei für über unter vom durch als auch ist sind wird werden wie so nur nicht je pro
    es sie er man sich the a an of to is and or`.split(/\s+/)
);

/** Letters and digits; a decimal like "2.0" stays whole. */
const WORD = /[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu;

/** From this length on, words may match by their stem. */
const MIN_STEM = 4;
const STEM_SHARE = 0.75;

const isCounted = (word: string): boolean =>
    !FILLER_WORDS.has(word) && (word.length > 1 || /\p{N}/u.test(word));

/** The same for all ways to write a word: "Schlüssel", "schluessel". */
function foldWord(word: string): string {
    return word
        .toLowerCase()
        .replaceAll('ß', 'ss')
        .replaceAll('ä', 'ae')
        .replaceAll('ö', 'oe')
        .replaceAll('ü', 'ue')
        .normalize('NFD')
        .replaceAll(/\p{M}/gu, '');
}

/** "config" and "configuration", but not "netzwerk" and "netzteil". */
function sharesStem(a: string, b: string): boolean {
    const shorter = Math.min(a.length, b.length);
    if (shorter < MIN_STEM) return false;
    let common = 0;
    while (common < shorter && a[common] === b[common]) common++;
    return common >= Math.max(MIN_STEM, Math.ceil(shorter * STEM_SHARE));
}

export interface AnswerPart {
    readonly text: string;
    /** Whether the student wrote this too. */
    readonly isHit: boolean;
}

/** "4 GB RAM" reads as one phrase: hits with only spaces between them are one. */
function mergeHits(parts: readonly AnswerPart[]): AnswerPart[] {
    const isJoint = (index: number): boolean =>
        /^ +$/.test(parts[index]?.text ?? '') &&
        parts[index - 1]?.isHit === true &&
        parts[index + 1]?.isHit === true;
    const merged: AnswerPart[] = [];
    for (const [index, part] of parts.entries()) {
        const isHit = part.isHit || isJoint(index);
        const last = merged.at(-1);
        if (last?.isHit === isHit)
            merged[merged.length - 1] = { text: last.text + part.text, isHit };
        else merged.push({ text: part.text, isHit });
    }
    return merged;
}

/**
 * Splits the right answer at the words that the student wrote too, so a near
 * miss can be compared at a glance.
 */
export function markHits(answer: string, written: string): AnswerPart[] {
    const words = Array.from(written.matchAll(WORD), ([word]) => foldWord(word));
    const counted = words.filter((word) => isCounted(word));
    const isHit = (word: string): boolean =>
        isCounted(word) && counted.some((other) => other === word || sharesStem(other, word));

    const parts: AnswerPart[] = [];
    let end = 0;
    for (const { 0: word, index } of answer.matchAll(WORD)) {
        if (!isHit(foldWord(word))) continue;
        if (index > end) parts.push({ text: answer.slice(end, index), isHit: false });
        parts.push({ text: word, isHit: true });
        end = index + word.length;
    }
    if (end < answer.length) parts.push({ text: answer.slice(end), isHit: false });
    return mergeHits(parts);
}
