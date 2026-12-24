/** How a card is asked: every type of card is an exercise of its own. */
export interface Result {
    /** How much of it was right, from 0 to 1. */
    readonly score: number;
    /** What was found of how much; only shown when the answer is partly right. */
    readonly detail: string;
}

export interface Exercise {
    /** The question, where it is not simply the one of the card. */
    readonly question?: string;
    /** Whether the answer is typed: then the field gets the focus. */
    readonly isTyped: boolean;
    /**
     * A key on the side of the question.
     * @returns whether the exercise knew what to do with it
     */
    readonly press?: (key: string) => boolean;
    /**
     * Shows the answer on the back of the card.
     * @returns null when only the student can say how well they knew it
     */
    readonly reveal: () => Result | null;
}

/** The number on a key, from 1 to 9; 0 for any other key. */
export function digitOf(key: string): number {
    return /^[1-9]$/.test(key) ? Number(key) : 0;
}
