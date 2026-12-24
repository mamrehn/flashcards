/**
 * The cards of a deck that can be played live: multiple choice and matching.
 * Free text can't be scored in a few seconds, it stays in the study app.
 *
 * @pure
 */
import {
    type Card,
    type ChoiceCard,
    isChoiceCard,
    isMatchingCard,
    type MatchingCard,
} from '../../deck/card.ts';
import { assignmentsOf, realPairsOf, termsOf } from '../../deck/matching.ts';
import { parseDeckCards } from '../../deck/parse-card.ts';
import { isPlainObject } from '../../shared/json.ts';

export type QuizCard = ChoiceCard | MatchingCard;

/** The relay takes at most 20 numbers for an answer, two for each pair. */
const MAX_PAIRS = 10;

/** Everything there is to read apart from the question itself. */
export function itemsOf(card: QuizCard): readonly string[] {
    return isMatchingCard(card) ? [...termsOf(card), ...assignmentsOf(card)] : card.options;
}

export function topicsOf({ categories = [] }: Card): string[] {
    return [...new Set(categories.map((name) => name.trim()).filter(Boolean))];
}

function canBePlayed(card: Card): card is QuizCard {
    if (!card.question.trim()) return false;
    if (!isMatchingCard(card)) return isChoiceCard(card);
    const count = realPairsOf(card).length;
    return count > 0 && count <= MAX_PAIRS;
}

/** The cards in a file: `{ cards }`, `{ questions }`, or just the list. */
function cardList(file: unknown): readonly unknown[] {
    const { cards, questions } = isPlainObject(file) ? file : {};
    return [file, cards, questions].find((list) => Array.isArray(list)) ?? [];
}

export interface ReadCards {
    readonly cards: readonly QuizCard[];
    /** How many of the file can't be played live. */
    readonly skipped: number;
}

export function readQuizCards(file: unknown): ReadCards {
    const given = cardList(file);
    const cards = parseDeckCards({ cards: given }).filter((card) => canBePlayed(card));
    return { cards, skipped: given.length - cards.length };
}
