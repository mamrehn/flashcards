/** Leads through a round: one card after the other, then the results. */
import { celebrate, clear as clearConfetti, grand, pop } from '../../shared/confetti.ts';
import { byId, onClick, prefersReducedMotion } from '../../shared/dom.ts';
import { throttled } from '../../shared/throttled.ts';
import { CardTable } from '../cards/card-table.ts';
import { answerField } from '../cards/own-answer.ts';
import { drawSolvedTick, verdict } from '../cards/verdict.ts';
import { type GradedAnswer, levelOf } from '../progress/card-progress.ts';
import type { Achievements } from '../progress/journal-entries.ts';
import { findMilestones, type Milestones } from '../progress/milestones.ts';
import type { StudyData } from '../study-data.ts';
import { KeyboardHints } from './keyboard-hints.ts';
import { Pace } from './pace.ts';
import { hideResults, pressOnResults, type RoundStart, showResults } from './results.ts';
import { Round, type RoundSource } from './round.ts';
import { growPortion, landingPoint, type RoundCount, showPosition } from './round-bar.ts';
import { orderRound } from './round-order.ts';

const elements = {
    note: byId('session-note', HTMLElement),
    reveal: byId('show-answer', HTMLButtonElement),
    undo: byId('undo-btn', HTMLButtonElement),
    restart: byId('restart-btn', HTMLButtonElement),
};

/** The best rating is celebrated so long before the next card. */
const CLOSURE_MS = 750;
/** So long a rating stays marked. */
const STAMP_MS = 250;
/** The tick is drawn into the magnifier (cards.css: .solved-tick), then the confetti. */
const SOLVED_MS = 600;
/** The results settle before the bar grows, and before a round is celebrated. */
const BAR_GROWS_MS = 1000;
const CELEBRATION_MS = 1400;
/** A round worth celebrating, in percent. */
const STRONG_ROUND = 80;
/** A little below 1, for thirds that add up. */
const FULL_SCORE = 0.999;
const UNDO_THROTTLE_MS = 300;

export interface SessionOptions {
    readonly data: StudyData;
    readonly asksConfidence: () => boolean;
}

export class StudySession {
    readonly #data: StudyData;
    readonly #table: CardTable;
    readonly #pace = new Pace();
    readonly #hints = new KeyboardHints();
    #round: Round | null = null;
    #start: RoundStart = { percent: 0, sitting: 0 };
    #isAdvancing = false;
    /** From before the results; null while cards are asked. */
    #achievementsBefore: Achievements | null = null;

    constructor({ data, asksConfidence }: SessionOptions) {
        this.#data = data;
        this.#table = new CardTable({
            data,
            asksConfidence,
            onAnswer: (answer, button) => {
                this.#answer(answer, button);
            },
            onNext: () => void this.#next(),
        });
        onClick(elements.reveal, () => {
            this.#reveal();
        });
        answerField.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            this.#reveal();
        });
        const undo = throttled(() => {
            this.undo();
        }, UNDO_THROTTLE_MS);
        onClick(elements.undo, undo);
        onClick(elements.restart, () => {
            if (this.#round) this.start(this.#round.source);
        });
    }

    start(source: RoundSource): void {
        this.stop();
        const { progress, journal } = this.#data;
        // Cards that were chosen by how well they sit are in order already.
        const { cards, note } =
            source.kind === 'levels'
                ? { cards: source.cards, note: '' }
                : orderRound(source.cards, (card) => progress.of(card), new Date());
        this.#round = new Round(source, cards);
        this.#start = {
            percent: this.#data.knowledgeOfDecks(source.decks).percent,
            sitting: this.#data.levelsOf(cards).levels[3],
        };
        this.#achievementsBefore = null;
        journal.startRound();
        elements.note.textContent = note;
        elements.note.hidden = note === '';
        hideResults();
        this.#table.flipCard.setShown(true);
        this.#showCard();
    }

    /** Calls off what is still moving; before leaving, too. */
    stop(): void {
        this.#pace.cancel();
        this.#hints.stopPointing();
        this.#isAdvancing = false;
    }

    /** Takes the last answer back, or only turns a card that is not rated yet. */
    undo(): void {
        this.stop();
        void clearConfetti(1);
        const round = this.#round;
        if (!round) return;
        if (this.#isWaitingForRating) {
            this.#table.turnBack();
            this.#updateUndo();
            return;
        }
        const answer = round.undo();
        if (!answer) return;
        // Finishing again awards the milestones afresh.
        if (this.#achievementsBefore) {
            this.#data.journal.setAchievements(this.#achievementsBefore);
            this.#achievementsBefore = null;
            hideResults();
            this.#table.flipCard.setShown(true);
        }
        this.#data.progress.restore(answer.card, answer.progressBefore);
        this.#record();
        this.#showCard();
    }

    toggleHints(): void {
        this.#hints.toggle();
    }

    /** @returns whether the key had a meaning here */
    press(event: KeyboardEvent): boolean {
        if (event.key === 'Backspace') {
            this.undo();
            return true;
        }
        return this.#achievementsBefore ? pressOnResults(event.key) : this.#table.press(event);
    }

    /** The card is turned, but only the student can say how well it went. */
    get #isWaitingForRating(): boolean {
        const { flipCard } = this.#table;
        return flipCard.isShown && flipCard.isTurned && this.#round?.isAnswered === false;
    }

    /** How the cards answered so far sit. */
    #count(round: Round): RoundCount {
        const { levels } = this.#data.levelsOf(round.answeredCards);
        return { levels, total: round.cards.length };
    }

    #showCard(): void {
        const round = this.#round;
        const card = round?.card;
        if (!round) return;
        if (!card) {
            this.#finish(round);
            return;
        }
        this.#table.open(card, Math.min(round.cards.length - round.position - 1, 2));
        showPosition(round.position, this.#count(round));
        this.#updateUndo();
    }

    #updateUndo(): void {
        const canUndo = this.#round !== null && this.#round.answers.length > 0;
        elements.undo.disabled = !canUndo && !this.#table.flipCard.isTurned;
    }

    #reveal(): void {
        const { flipCard } = this.#table;
        if (flipCard.isTurned) return;
        this.#table.reveal();
        this.#updateUndo();
        // The keys pay off on this side, so this is where they are pointed at,
        // but not on a card that is being celebrated.
        const isCelebrated = this.#round?.isAnswered && this.#round.answers.at(-1)?.score === 1;
        if (!this.#hints.isDue || isCelebrated) return;
        void this.#pace.after(flipCard.moved(), () => {
            this.#hints.point();
        });
    }

    #answer(answer: GradedAnswer, button?: HTMLButtonElement): void {
        const round = this.#round;
        const card = round?.card;
        if (!card || round.isAnswered) return;
        round.answer(answer, this.#data.progress.of(card));
        this.#data.progress.answer(card, answer);
        elements.note.hidden = true;
        this.#record();

        const isFull = answer.score >= FULL_SCORE;
        if (button) {
            // The rating is the way on: it stays marked for a moment.
            if (isFull) this.#celebrateFrom(button);
            this.#pace.later(() => void this.#next(), isFull ? CLOSURE_MS : STAMP_MS);
        } else if (isFull) {
            void this.#pace.after(this.#table.flipCard.moved(), () => {
                this.#celebrateVerdict();
            });
        }
    }

    #celebrateFrom(origin: HTMLElement): void {
        this.#hints.stopPointing();
        pop(origin);
    }

    /** First the result, then the confetti from it. */
    #celebrateVerdict(): void {
        const celebrateIt = (): void => {
            this.#celebrateFrom(verdict);
        };
        if (drawSolvedTick()) this.#pace.later(celebrateIt, SOLVED_MS);
        else celebrateIt();
    }

    /** Brings the journal up to the last answer. */
    #record(): void {
        const session = this.#round?.toSession(new Date()) ?? null;
        this.#data.journal.recordRound(session && { session, snapshot: this.#data.takeSnapshot() });
    }

    /**
     * One thing after the other: the celebration fades, the card flies into its
     * portion of the bar, the next one moves up.
     */
    async #next(): Promise<void> {
        const round = this.#round;
        if (!round?.isAnswered || this.#isAdvancing) return;
        this.stop();
        this.#isAdvancing = true;
        const { signal } = this.#pace;
        /** Undone or left in the meantime. */
        const isCalledOff = (): boolean => signal.aborted;
        await clearConfetti();
        if (isCalledOff()) return;
        await this.#flyToBar(round);
        if (isCalledOff()) return;
        this.#isAdvancing = false;
        round.next();
        this.#showCard();
    }

    async #flyToBar(round: Round): Promise<void> {
        const { card } = round;
        const level = (card && levelOf(this.#data.progress.of(card))) ?? 0;
        const count = this.#count(round);
        const isThere =
            prefersReducedMotion() ||
            (await this.#table.flipCard.flyTo(landingPoint(level, count)));
        if (isThere) growPortion(level, count);
    }

    #finish(round: Round): void {
        const milestones = this.#findMilestones(round);
        this.#achievementsBefore = this.#data.journal.achievements;
        this.#data.journal.setAchievements(milestones.achievements);
        this.#table.flipCard.setShown(false);
        const growBar = showResults({
            round,
            start: this.#start,
            data: this.#data,
            milestones,
        });
        this.#pace.later(growBar, BAR_GROWS_MS);
        // The bigger shows are for real milestones, after the results are there.
        const show = milestones.mastered.length > 0 ? grand : celebrate;
        if (show === grand || round.percent >= STRONG_ROUND) {
            this.#pace.later(show, CELEBRATION_MS);
        }
    }

    #findMilestones({ source, percent }: Round): Milestones {
        const { decks, journal } = this.#data;
        const standings = source.decks
            .filter((name) => decks.has(name))
            .map((name) => ({
                name,
                ...this.#data.knowledgeOfDecks([name]),
                goal: this.#data.goalOfDecks([name]),
            }));
        return findMilestones(journal.achievements, standings, percent, new Date());
    }
}
