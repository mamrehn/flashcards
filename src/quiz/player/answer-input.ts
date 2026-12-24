/** How a kind of question is answered on the phone. */
export interface AnswerInput {
    /** What to do, while there is nothing to send yet. */
    readonly hint: string;
    /** Indices of the options; for matching [term, assignment, term, …]. */
    readonly answer: readonly number[];
}
