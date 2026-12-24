/** The own result of a question, while the board shows the solution. */
import type { QuestionMessage, ResultMessage } from '../../../server/src/protocol.ts';
import { byId, make, prefersReducedMotion, setHidden } from '../../shared/dom.ts';
import { levelMark } from '../../shared/icons.ts';
import { Timeout } from '../../shared/timeout.ts';
import { celebrateAnswer, endCelebration } from '../celebration.ts';
import { formatPoints, placesUpText, pointsText, questionPosition } from '../wording.ts';
import { answerRows } from './answer-rows.ts';
import { countScored, type OwnRound } from './own-rounds.ts';
import { tallyBars } from './tally-bars.ts';
import { type Verdict, VERDICT_WORDS, verdictLine } from './verdict.ts';

const elements = {
    position: byId('result-position', HTMLElement),
    status: byId('result-status', HTMLElement),
    sign: byId('result-icon', HTMLElement),
    verdict: byId('result-label', HTMLElement),
    points: byId('result-points-pop', HTMLElement),
    details: byId('result-display', HTMLElement),
    moved: byId('result-moved', HTMLElement),
    tally: byId('result-tally', HTMLElement),
    hope: byId('result-hope', HTMLElement),
    waiting: byId('waiting-for-next', HTMLElement),
};

/** The result slides in and the points pop: then it is the turn of the confetti. */
const CELEBRATION_MS = 950;
/** More bars than this don't fit beside the text. */
const SHOWN_ROUNDS = 8;

export interface OwnResult {
    readonly question: QuestionMessage;
    readonly result: ResultMessage;
    readonly answer: readonly number[];
    readonly verdict: Verdict;
    /** The phone has sent what was chosen when the time was up. */
    readonly wasSentByTimer: boolean;
    /** The points of this question. */
    readonly gained: number;
    /** All points so far. */
    readonly score: number;
    /** With this one. */
    readonly rounds: readonly OwnRound[];
    readonly avatar: string;
}

function verdictSign(verdict: Verdict): HTMLElement[] {
    if (verdict === 'correct') return [levelMark(3, 76, 'check')];
    return verdict === 'partial' ? [levelMark(1, 56)] : [];
}

/** Nothing when there were none. */
function showPoints(gained: number): void {
    const { points } = elements;
    setHidden(points, gained <= 0);
    points.classList.remove('animate-pop');
    points.textContent = gained > 0 ? `+${formatPoints(gained)}` : '';
    if (gained <= 0) return;
    // Reading the size makes the browser notice that the class was gone.
    points.getBoundingClientRect();
    points.classList.add('animate-pop');
}

function resultDetails(own: OwnResult): HTMLElement[] {
    const { question, result, answer, verdict, gained, wasSentByTimer } = own;
    const line = verdictLine(
        { correct: result.correct, matching: question.matching ?? null },
        answer
    );
    const details: HTMLElement[] = [];
    if (gained > 0 && question.doublePoints) details.push(make('p', '', 'Doppelte Punkte'));
    if (line) details.push(make('p', '', line));
    if (verdict !== 'correct') details.push(answerRows(question, result.correct, answer));
    if (wasSentByTimer) {
        const note = 'Bei Zeitablauf gesendet, ohne Bonus für Tempo.';
        details.push(make('p', 'auto-submit-note', note));
    }
    return details;
}

/** How the quiz goes so far, as soon as there is something to sum up. */
function showTally(score: number, rounds: readonly OwnRound[]): void {
    const scored = countScored(rounds);
    const text = make('div', '', make('strong', '', pointsText(score)));
    if (scored > 1) {
        const inARow = scored === rounds.length ? ' in Folge' : '';
        text.append(make('p', '', `${scored}-mal${inARow} gepunktet`));
    }
    setHidden(elements.tally, scored === 0 || rounds.length < 2);
    elements.tally.replaceChildren(tallyBars(rounds.slice(-SHOWN_ROUNDS)), text);
}

export class ResultView {
    readonly #celebration = new Timeout();

    show(own: OwnResult): void {
        const { question, result, verdict } = own;
        elements.position.textContent = questionPosition(question.index, question.total);
        elements.status.dataset['state'] = verdict;
        elements.verdict.textContent = VERDICT_WORDS[verdict];
        elements.sign.replaceChildren(...verdictSign(verdict));
        showPoints(own.gained);
        elements.details.replaceChildren(...resultDetails(own));

        const up = result.place?.up ?? 0;
        // The last place stays a secret until the podium.
        setHidden(elements.moved, up === 0 || result.isFinal || verdict === 'incorrect');
        elements.moved.replaceChildren(make('strong', '', placesUpText(up)));
        showTally(own.score, own.rounds);
        // After a wrong answer a reason to go on.
        const isLast = question.index + 1 >= question.total;
        setHidden(elements.hope, isLast || verdict === 'correct' || verdict === 'partial');
        elements.waiting.textContent = result.isFinal
            ? 'Gleich kommt die Siegerehrung an der Tafel.'
            : 'Gleich geht es an der Tafel weiter.';

        this.#celebration.cancel();
        if (verdict === 'correct') {
            this.#celebration.start(
                () => {
                    celebrateAnswer(own.avatar);
                },
                prefersReducedMotion() ? 0 : CELEBRATION_MS
            );
        }
    }

    /** The next question gets the screen for itself. */
    clear(): void {
        this.#celebration.cancel();
        endCelebration();
        elements.details.replaceChildren();
    }
}
