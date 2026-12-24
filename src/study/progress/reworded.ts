/**
 * Finds cards again whose question was only reworded in an update of the deck.
 * The question is the key of a card's progress, which would be lost otherwise.
 *
 * @pure
 */
import {
    type Card,
    type ChoiceCard,
    isIdentifyCard,
    type MatchingCard,
    type TextCard,
} from '../../deck/card.ts';
import { groupBy } from '../../shared/group-by.ts';

/** Everything but the question, and what can change without making it another card. */
function contentOf(card: Card): string {
    // A corrected name is still the same person, another picture is another one.
    if (isIdentifyCard(card)) return JSON.stringify(card.media ?? card.labels);
    const { answer, options, correct, pairs, code }: Partial<TextCard & ChoiceCard & MatchingCard> =
        card;
    return JSON.stringify([answer, options, correct, pairs, code]);
}

/**
 * The questions that the other version of the deck does not have, by the
 * content of their cards. Null where several cards share it: nobody can tell
 * which one is which.
 */
function questionsMissingIn(
    cards: readonly Card[],
    others: readonly Card[]
): Map<string, string | null> {
    const known = new Set(others.map(({ question }) => question));
    const byContent = groupBy(
        cards.filter(({ question }) => !known.has(question)),
        (card) => contentOf(card)
    );
    return new Map(
        Array.from(byContent, ([content, [first, ...rest]]) => [
            content,
            first && rest.length === 0 ? first.question : null,
        ])
    );
}

/** The questions of the same card before and after the update. */
export function rewordedQuestions(
    before: readonly Card[],
    after: readonly Card[]
): [from: string, to: string][] {
    const added = questionsMissingIn(after, before);
    return Array.from(questionsMissingIn(before, after), ([content, from]) => [
        from,
        added.get(content) ?? null,
    ]).filter((move): move is [string, string] => move[0] !== null && move[1] !== null);
}
