/**
 * What the relay takes at most. Checked before the room opens: a question it
 * turns down in the middle of the game would leave the class waiting.
 *
 * @pure
 */
import { cardCode } from '../../../deck/card.ts';
import { itemsOf, type QuizCard } from '../quiz-card.ts';

const MAX_QUESTION_CHARS = 4000;
const MAX_CODE_CHARS = 4000;
const MAX_OPTION_CHARS = 500;
const MAX_OPTIONS = 20;

const isTooLong = (text: string): boolean => text.length > MAX_OPTION_CHARS;

function problemOf(card: QuizCard, name: string): string | null {
    const question = card.question.length;
    const code = cardCode(card).length;
    const items = itemsOf(card);
    const longOption = items.findIndex((item) => isTooLong(item));
    if (question > MAX_QUESTION_CHARS) {
        return `${name} ist zu lang (${question}/${MAX_QUESTION_CHARS} Zeichen).`;
    }
    if (code > MAX_CODE_CHARS) {
        return `${name}: Code ist zu lang (${code}/${MAX_CODE_CHARS} Zeichen).`;
    }
    if (items.length > MAX_OPTIONS) {
        return `${name} hat zu viele Optionen (${items.length}/${MAX_OPTIONS}).`;
    }
    if (longOption !== -1) {
        const length = items[longOption]?.length ?? 0;
        return `${name}, Option ${longOption + 1} ist zu lang (${length}/${MAX_OPTION_CHARS} Zeichen).`;
    }
    return null;
}

/** @returns what is wrong with the first card that can't be sent, or null */
export function findRelayProblem(cards: readonly QuizCard[]): string | null {
    const problems = cards.map((card, index) => problemOf(card, `Frage ${index + 1}`));
    return problems.find((problem) => problem !== null) ?? null;
}
