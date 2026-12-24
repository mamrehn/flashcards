/**
 * How long the class has for each question: the more there is to read, the
 * longer, between the two limits the teacher has set.
 *
 * @pure
 */
import { cardCode, isMatchingCard } from '../../../deck/card.ts';
import { itemsOf, type QuizCard } from '../quiz-card.ts';

export interface TimeLimits {
    readonly min: number;
    readonly max: number;
}

/** A pair takes two taps, not one. */
const MATCHING_FACTOR = 1.5;

function charactersToRead(card: QuizCard): number {
    const items = itemsOf(card).join('').length;
    return (
        card.question.length +
        cardCode(card).length +
        (isMatchingCard(card) ? Math.round(items * MATCHING_FACTOR) : items)
    );
}

/** @returns the seconds for each card */
export function questionTimes(cards: readonly QuizCard[], { min, max }: TimeLimits): number[] {
    const lengths = cards.map((card) => charactersToRead(card));
    const shortest = Math.min(...lengths);
    const range = Math.max(...lengths) - shortest;
    return lengths.map((length) => {
        const share = range === 0 ? 0.5 : (length - shortest) / range;
        return Math.round(min + share * (max - min));
    });
}
