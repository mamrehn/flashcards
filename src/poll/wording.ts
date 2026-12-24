/** @pure */

const NUMBER_WORDS = [
    'null',
    'einen',
    'zwei',
    'drei',
    'vier',
    'fünf',
    'sechs',
    'sieben',
    'acht',
    'neun',
    'zehn',
    'elf',
    'zwölf',
];

/** "zwei"; from 13 on "13". */
export function inWords(count: number): string {
    return NUMBER_WORDS[count] ?? String(count);
}

/** How the numbers in the result come about. */
export function countingRule(picksPerVoter: number): string {
    return picksPerVoter === 1
        ? 'Geheim abgestimmt, eine Stimme pro Person.'
        : `Geheim abgestimmt. Platz 1 zählt ${inWords(picksPerVoter)} Punkte, Platz ${picksPerVoter} einen.`;
}

/** What the numbers count: votes, or points when several favourites have an order. */
export function unitOf(count: number, picksPerVoter: number | undefined): string {
    if (picksPerVoter === 1) return count === 1 ? 'Stimme' : 'Stimmen';
    return count === 1 ? 'Punkt' : 'Punkte';
}

/** The step of the type size of a question on the board. */
export type QuestionLength = 'short' | 'medium' | 'long';

export function questionLength(question: string): QuestionLength {
    if (question.length <= 60) return 'short';
    return question.length <= 160 ? 'medium' : 'long';
}
