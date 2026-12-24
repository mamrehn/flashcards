/**
 * One game: its questions in their order, what they are worth, and what the
 * class got right.
 *
 * @pure
 */
import type { TeamResult } from '../../../server/src/protocol.ts';
import { answerPoints, questionPoints, shareOfAnswer } from '../scoring.ts';
import type { LiveQuestion } from './live-question.ts';
import type { Player, Players } from './players.ts';

/** What the class aims for together. */
export interface ClassGoal {
    readonly percent: number;
    readonly isShown: boolean;
}

export interface TopicResult {
    readonly name: string;
    readonly percent: number;
}

/** What the class got right in one round. */
interface RoundResult {
    readonly topics: readonly string[];
    /** Of all who could answer, added up. */
    readonly shares: number;
    readonly players: number;
}

/** Every fifth question counts double, and the last one. */
const DOUBLE_EVERY = 5;
const DOUBLE_FACTOR = 2;

const sum = (numbers: readonly number[]): number =>
    numbers.reduce((total, number) => total + number, 0);

function percentOf(results: readonly RoundResult[]): number {
    const players = sum(results.map((result) => result.players));
    return players === 0
        ? 0
        : Math.round((sum(results.map(({ shares }) => shares)) / players) * 100);
}

export class Game {
    readonly #questions: readonly [LiveQuestion, ...LiveQuestion[]];
    readonly #goal: ClassGoal;
    readonly #results: RoundResult[] = [];
    #index = 0;
    #isEndCalled = false;

    constructor(questions: readonly [LiveQuestion, ...LiveQuestion[]], goal: ClassGoal) {
        this.#questions = questions;
        this.#goal = goal;
    }

    /** The number of the current question, counted from 0. */
    get index(): number {
        return this.#index;
    }

    get question(): LiveQuestion {
        return this.#questions[this.#index] ?? this.#questions[0];
    }

    /** Fewer than there are questions once the teacher has called the last one. */
    get roundCount(): number {
        return this.#isEndCalled ? this.#index + 1 : this.#questions.length;
    }

    get roundsLeft(): number {
        return this.roundCount - this.#index - 1;
    }

    get isLastRound(): boolean {
        return this.roundsLeft === 0;
    }

    get team(): TeamResult {
        const { percent, isShown } = this.#goal;
        return { percent: percentOf(this.#results), goal: isShown ? percent : null };
    }

    /** What the class got right in the last round, in percent. */
    get lastPercent(): number {
        return percentOf(this.#results.slice(-1));
    }

    /** What the class got right for each topic, best first. */
    get topics(): TopicResult[] {
        const names = new Set(this.#results.flatMap(({ topics }) => topics));
        return Array.from(names, (name) => ({
            name,
            percent: percentOf(this.#results.filter(({ topics }) => topics.includes(name))),
        })).toSorted((a, b) => b.percent - a.percent);
    }

    /** @param index - of any round, for the way to the end on the topic screen */
    isDouble(index: number): boolean {
        return index === this.roundCount - 1 || (index + 1) % DOUBLE_EVERY === 0;
    }

    next(): void {
        this.#index = Math.min(this.#index + 1, this.#questions.length - 1);
    }

    /** The next question is the last one, however many there are. */
    skipToLast(): void {
        this.next();
        this.#isEndCalled = true;
    }

    /** Gives everyone their points for the current question. */
    score(players: Players): void {
        for (const player of players.all) players.change(player.id, this.#scoreOf(player));
        const { involved } = players;
        this.#results.push({
            topics: this.question.topics,
            shares: sum(involved.map(({ share }) => share)),
            players: involved.length,
        });
        players.updatePlaces();
    }

    #scoreOf({ score, answer, secondsTaken }: Player): Pick<Player, 'share' | 'score'> {
        const { question } = this;
        const share = shareOfAnswer(question, answer ?? []);
        const points = answerPoints({
            share,
            points: questionPoints(this.#index, this.#questions.length),
            seconds: question.seconds,
            secondsTaken,
        });
        const factor = this.isDouble(this.#index) ? DOUBLE_FACTOR : 1;
        return { share, score: score + factor * points };
    }
}
