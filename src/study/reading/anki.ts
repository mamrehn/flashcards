/**
 * Cards as a text file that Anki can import.
 *
 * @pure
 */
import {
    canonicalLabel,
    type Card,
    cardCode,
    isChoiceCard,
    isIdentifyCard,
    isMatchingCard,
} from '../../deck/card.ts';
import { codeParts, optionLetter } from '../../shared/code-text.ts';
import type { DeckCard } from '../deck-card.ts';
import { pairLine } from './card-text.ts';

const HEADER = [
    '#separator:tab',
    '#html:true',
    '#tags column:4',
    '#columns:Front\tBack\tExtra\tTags',
];

const LINE_BREAK = '<br>';

/**
 * A text for a field. The fields are HTML, so a question such as "Ist 3 < 5?"
 * or "Was macht <title>?" is escaped to show as written.
 */
function field(text: string): string {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('\t', ' ')
        .replaceAll('\n', '<br>');
}

/** A text with its code in <code> or <pre>. */
function fieldWithCode(text: string): string {
    return codeParts(text)
        .map((part) => {
            if (part.kind === 'text') return field(part.text);
            const tag = part.kind === 'block' ? 'pre' : 'code';
            return `<${tag}>${field(part.text)}</${tag}>`;
        })
        .join('');
}

interface Note {
    /** Below the question. */
    readonly choices?: string;
    readonly back: string;
    readonly extras?: readonly string[];
}

function noteOf(card: Card): Note {
    if (isIdentifyCard(card)) return { back: field(canonicalLabel(card)) };
    if (isMatchingCard(card)) {
        return { back: field(card.pairs.map((pair) => pairLine(pair)).join('\n')) };
    }
    if (!isChoiceCard(card)) return { back: field(card.answer) };
    const options = card.options.map(
        (option, index) => `${optionLetter(index)}) ${fieldWithCode(option)}`
    );
    return {
        choices: options.join(LINE_BREAK),
        back: card.correct.map((index) => options[index]).join(LINE_BREAK),
        extras: Object.entries(card.explanations ?? {}).map(
            ([index, text]) => `${optionLetter(Number(index))}: ${fieldWithCode(text)}`
        ),
    };
}

/** Anki separates tags by spaces. */
const tag = (text: string): string => text.replaceAll(/\s+/g, '_');

function ankiLine({ card, deck }: DeckCard): string {
    const { choices, back, extras = [] } = noteOf(card);
    const code = cardCode(card);
    const front = [
        field(card.question),
        code && `<pre>${field(code)}</pre>`,
        choices && LINE_BREAK + LINE_BREAK + choices,
    ];
    const explanation = card.explanation ? [field(card.explanation)] : [];
    return [
        front.filter(Boolean).join(''),
        back,
        [...extras, ...explanation].join(LINE_BREAK),
        [...(card.categories ?? []).map((name) => tag(name)), `deck::${tag(deck)}`].join(' '),
    ].join('\t');
}

export function toAnki(cards: readonly DeckCard[]): string {
    return [...HEADER, ...cards.map((card) => ankiLine(card))].join('\n');
}
