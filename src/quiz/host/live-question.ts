/**
 * A card, laid out for the round in which it is asked.
 *
 * @pure
 */
import type { StartQuestionMessage } from '../../../server/src/protocol.ts';
import {
    cardCode,
    type ChoiceCard,
    isMatchingCard,
    type MatchingCard,
    type MatchingPair,
} from '../../deck/card.ts';
import { shuffled } from '../../shared/random.ts';
import type { Solution } from '../scoring.ts';
import { assignmentsOf, type QuizCard, termsOf, topicsOf } from './quiz-card.ts';

export interface LiveQuestion extends Solution {
    readonly question: string;
    readonly code: string;
    /** For highlight.js, '' when the card names none. */
    readonly codeLanguage: string;
    /** In the order of this round; for matching the terms first, then the assignments. */
    readonly options: readonly string[];
    readonly topics: readonly string[];
    /** The time to answer. */
    readonly seconds: number;
}

type Layout = Pick<LiveQuestion, 'options' | 'correct' | 'matching'>;

/** The relay cuts off anything longer. */
const MAX_LANGUAGE_CHARS = 32;

function layoutChoice({ options, correct }: ChoiceCard): Layout {
    const order = shuffled([...options.keys()]);
    return {
        options: order.map((index) => options[index] ?? ''),
        correct: correct.map((index) => order.indexOf(index)),
        matching: null,
    };
}

function hasRepeats(items: readonly unknown[]): boolean {
    return new Set(items).size < items.length;
}

/** Not one of the assignments that belong to nothing. */
function isReal(pair: MatchingPair): pair is MatchingPair & { left: string } {
    return pair.left !== null;
}

function layoutMatching(card: MatchingCard): Layout {
    const terms = termsOf(card);
    const assignments = shuffled(assignmentsOf(card));
    const real = card.pairs.filter((pair) => isReal(pair));
    const pairs = [...new Map(real.map((pair) => [JSON.stringify(pair), pair])).values()];
    return {
        options: [...terms, ...assignments],
        correct: pairs.flatMap(({ left, right }) => [
            terms.indexOf(left),
            terms.length + assignments.indexOf(right),
        ]),
        matching: {
            left: terms.length,
            pairs: pairs.length,
            reuseLeft: hasRepeats(pairs.map(({ left }) => left)),
            reuseRight: hasRepeats(pairs.map(({ right }) => right)),
        },
    };
}

export function toLiveQuestion(card: QuizCard, seconds: number): LiveQuestion {
    return {
        question: card.question,
        code: cardCode(card),
        codeLanguage: card.codeLanguage?.trim().slice(0, MAX_LANGUAGE_CHARS) ?? '',
        topics: topicsOf(card),
        seconds,
        ...(isMatchingCard(card) ? layoutMatching(card) : layoutChoice(card)),
    };
}

interface RoundInfo {
    readonly index: number;
    readonly total: number;
    readonly doublePoints: boolean;
}

/** The question as the relay gets it. */
export function questionMessage(
    { question, code, codeLanguage, options, matching, topics, seconds }: LiveQuestion,
    round: RoundInfo
): StartQuestionMessage {
    return {
        type: 'start_question',
        question,
        options,
        categories: topics,
        duration: seconds,
        ...round,
        ...(code && { code }),
        ...(codeLanguage && { codeLanguage }),
        ...(matching && { matching }),
    };
}
