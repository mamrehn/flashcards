/**
 * One round: the cards in their order, and what was answered so far.
 *
 * @pure
 */
import type { DeckCard } from '../deck-card.ts';
import type { Estimate } from '../progress/calibration.ts';
import type { CardProgress, GradedAnswer } from '../progress/card-progress.ts';
import type { SessionEntry } from '../progress/journal-entries.ts';

/** Where the cards of a round come from. */
export interface RoundSource {
    /** `levels`: chosen by how well they sit, across all decks. */
    readonly kind: 'decks' | 'levels';
    /** The names of the decks; none for a round across all of them. */
    readonly decks: readonly string[];
    readonly cards: readonly DeckCard[];
}

/** Under this name, rounds across all decks stand in the journal. */
export const LEVELS_ROUND = 'SR Buckets';

export interface RoundAnswer extends GradedAnswer {
    readonly card: DeckCard;
    /** What was known about the card before; undefined for a new one. */
    readonly progressBefore: CardProgress | undefined;
}

export interface DeckResult {
    readonly deck: string;
    /** In percent. */
    readonly share: number;
}

const sum = (values: readonly number[]): number =>
    values.reduce((total, value) => total + value, 0);
const scoreOf = (answers: readonly RoundAnswer[]): number => sum(answers.map(({ score }) => score));
const percentOf = (answers: readonly RoundAnswer[]): number =>
    answers.length > 0 ? Math.round((scoreOf(answers) / answers.length) * 100) : 0;

export class Round {
    readonly source: RoundSource;
    readonly cards: readonly DeckCard[];
    #answers: readonly RoundAnswer[] = [];
    #position = 0;

    /** @param cards - those of the source, in the order they are asked */
    constructor(source: RoundSource, cards: readonly DeckCard[]) {
        this.source = source;
        this.cards = cards;
    }

    /** Counted from 0. */
    get position(): number {
        return this.#position;
    }

    /** Undefined at the end. */
    get card(): DeckCard | undefined {
        return this.cards[this.#position];
    }

    /** Whether the card on the table is answered. */
    get isAnswered(): boolean {
        return this.#answers.length > this.#position;
    }

    get answers(): readonly RoundAnswer[] {
        return this.#answers;
    }

    get answeredCards(): readonly DeckCard[] {
        return this.#answers.map(({ card }) => card);
    }

    /** Points; an answer that is partly right counts in part. */
    get score(): number {
        return scoreOf(this.#answers);
    }

    get percent(): number {
        return percentOf(this.#answers);
    }

    /** The answers where the student said before how sure they were. */
    get estimates(): readonly Estimate[] {
        return this.#answers.flatMap(({ confidence, score }) =>
            confidence === null ? [] : [{ confidence, score }]
        );
    }

    /** How each deck went, as far as it was asked. */
    get deckResults(): readonly DeckResult[] {
        return this.source.decks.flatMap((deck) => {
            const answers = this.#answers.filter(({ card }) => card.deck === deck);
            return answers.length > 0 ? [{ deck, share: percentOf(answers) }] : [];
        });
    }

    answer(answer: GradedAnswer, progressBefore: CardProgress | undefined): void {
        const { card } = this;
        if (card) this.#answers = [...this.#answers, { ...answer, card, progressBefore }];
    }

    next(): void {
        this.#position++;
    }

    /** Takes the last answer back and returns to its card. */
    undo(): RoundAnswer | undefined {
        const last = this.#answers.at(-1);
        this.#answers = this.#answers.slice(0, -1);
        if (last) this.#position = this.#answers.length;
        return last;
    }

    /**
     * The line of this round in the journal.
     * @returns null as long as nothing is answered
     */
    toSession(now: Date): SessionEntry | null {
        if (this.#answers.length === 0) return null;
        const { estimates } = this;
        const confidences = estimates.map(({ confidence }) => confidence);
        return {
            endedAt: now.toISOString(),
            deckNames: this.source.kind === 'levels' ? [LEVELS_ROUND] : this.source.decks,
            cardsAnswered: this.#answers.length,
            correct: Math.round(this.score * 10) / 10,
            avgScore: this.percent,
            avgConfidence: estimates.length > 0 ? sum(confidences) / estimates.length : null,
        };
    }
}
