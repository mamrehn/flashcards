/**
 * Cards as a table for Kahoot and Excel.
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
import { textWithoutMarks } from '../../shared/code-text.ts';
import type { DeckCard } from '../deck-card.ts';
import { pairLine } from './card-text.ts';

const HEADINGS = [
    'Frage',
    'Antwort',
    'Erklärung',
    'Optionen',
    'Korrekte Optionen',
    'Kategorien',
    'Deck',
];
/** Tells Excel that the file is UTF-8. */
const BYTE_ORDER_MARK = '\u{FEFF}';
const SEPARATOR = '; ';

/**
 * One quoted cell. German Excel expects semicolons between the cells, and it
 * takes a text that starts like a formula ("= weist zu") for one.
 */
function csvCell(text: string): string {
    const isFormula = /^[+=@-]/.test(text) && Number.isNaN(Number(text));
    return `"${isFormula ? "'" : ''}${text.replaceAll('"', '""')}"`;
}

/** Which columns are filled depends on the type of the card. */
interface Answers {
    readonly answer: string;
    readonly options?: readonly string[];
    readonly correct?: readonly string[];
    readonly explanations?: readonly string[];
}

function answersOf(card: Card): Answers {
    if (isIdentifyCard(card)) return { answer: canonicalLabel(card) };
    if (isMatchingCard(card)) {
        return { answer: card.pairs.map((pair) => pairLine(pair)).join(SEPARATOR) };
    }
    if (!isChoiceCard(card)) return { answer: card.answer };
    const options = card.options.map((option) => textWithoutMarks(option));
    return {
        answer: '',
        options,
        correct: card.correct.map((index) => options[index] ?? ''),
        explanations: Object.entries(card.explanations ?? {}).map(
            ([index, text]) => `${options[Number(index)] ?? index}: ${textWithoutMarks(text)}`
        ),
    };
}

function csvRow({ card, deck }: DeckCard): string[] {
    const { answer, options = [], correct = [], explanations = [] } = answersOf(card);
    return [
        [card.question, cardCode(card)].filter(Boolean).join('\n'),
        answer,
        [...explanations, card.explanation].filter(Boolean).join(SEPARATOR),
        options.join(SEPARATOR),
        correct.join(SEPARATOR),
        (card.categories ?? []).join(SEPARATOR),
        deck,
    ];
}

export function toCsv(cards: readonly DeckCard[]): string {
    const rows = [HEADINGS, ...cards.map((card) => csvRow(card))];
    return (
        BYTE_ORDER_MARK + rows.map((row) => row.map((cell) => csvCell(cell)).join(';')).join('\r\n')
    );
}
