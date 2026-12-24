/**
 * The end of a round: the card box, what the round did for the Lernstand, what
 * comes next. The plain score is one tap away, not the headline.
 */
import { byId, make, setHidden } from '../../shared/dom.ts';
import { goalBar } from '../goal-bar.ts';
import { describeEstimates } from '../progress/calibration.ts';
import type { Milestones } from '../progress/milestones.ts';
import type { StudyData } from '../study-data.ts';
import { formatScore } from '../wording.ts';
import { fillCardBox } from './card-box.ts';
import type { Round } from './round.ts';
import { describeRound } from './round-words.ts';

const elements = {
    view: byId('feedback', HTMLElement),
    box: byId('round-box', HTMLElement),
    lead: byId('round-lead', HTMLElement),
    milestones: byId('feedback-gamification', HTMLElement),
    knowledge: byId('feedback-knowledge', HTMLElement),
    details: byId('round-details', HTMLDetailsElement),
    score: byId('final-score', HTMLElement),
    estimates: byId('feedback-calibration', HTMLElement),
    decks: byId('deck-stats-container', HTMLElement),
    /** After a round of chosen decks. */
    ownButtons: [
        byId('restart-btn', HTMLButtonElement),
        byId('upload-new-btn', HTMLButtonElement),
        byId('feedback-progress-btn', HTMLButtonElement),
    ],
    /** After a round from the list of all cards. */
    manage: byId('return-to-sr-btn', HTMLButtonElement),
};

/** The results are in place by then. */
const FOCUS_MS = 100;

/** Where the student stood when the round began. */
export interface RoundStart {
    /** The Lernstand of the decks, in percent. */
    readonly percent: number;
    /** How many cards of the round sat. */
    readonly sitting: number;
}

export interface RoundResult {
    readonly round: Round;
    readonly start: RoundStart;
    readonly data: StudyData;
    readonly milestones: Milestones;
}

const nextButton = (): HTMLButtonElement | undefined =>
    [...elements.ownButtons, elements.manage].find(({ hidden }) => !hidden);

/**
 * The Lernstand before and after, with the goal.
 * @returns what lets the bar grow
 */
function showKnowledge({ round, start, data }: RoundResult): () => void {
    const { decks } = round.source;
    const { percent, total } = data.knowledgeOfDecks(decks);
    setHidden(elements.knowledge, total === 0);
    const before = make('span', 'goal-before', `vorher ${start.percent} %`);
    const isNews = start.percent > 0 && start.percent !== percent;
    const { element, fill } = goalBar(start.percent, data.goalOfDecks(decks));
    elements.knowledge.replaceChildren(
        make(
            'div',
            'goal-head',
            make('h3', '', 'Lernstand'),
            make('p', '', ...(isNews ? [before] : []), make('span', 'goal-now', `${percent} %`))
        ),
        element
    );
    return () => {
        fill.style.width = `${percent}%`;
    };
}

function showMilestones({ milestones, round, data }: RoundResult): void {
    const news = milestones.mastered.map((name) => `Deck gemeistert: ${data.decks.labelOf(name)}`);
    if (milestones.isBestRound) news.push(`Neue Bestleistung: ${round.percent} %`);
    elements.milestones.replaceChildren(...news.map((text) => make('span', 'gam-badge', text)));
    setHidden(elements.milestones, news.length === 0);
}

function showDetails({ round, data }: RoundResult): void {
    elements.details.open = false;
    const { percent, score, answers, estimates, deckResults, source } = round;
    elements.score.textContent = `${percent} % (${formatScore(score)} von ${answers.length})`;
    elements.estimates.textContent = describeEstimates(estimates);
    const lines = deckResults.map(({ deck, share }) =>
        make('li', '', `${data.decks.labelOf(deck)}: ${share} %`)
    );
    elements.decks.replaceChildren(
        ...(source.decks.length > 1 ? [make('ul', 'deck-stats-list', ...lines)] : [])
    );
}

/** @returns what lets the bar of the Lernstand grow, once everything has settled */
export function showResults(result: RoundResult): () => void {
    const { round, start, data } = result;
    const count = data.levelsOf(round.cards);
    fillCardBox(elements.box, count);
    elements.lead.textContent = describeRound(count, start.sitting);
    const growBar = showKnowledge(result);
    showMilestones(result);
    showDetails(result);

    const isByLevel = round.source.kind === 'levels';
    for (const button of elements.ownButtons) button.hidden = isByLevel;
    elements.manage.hidden = !isByLevel;
    setHidden(elements.view, false);
    setTimeout(() => nextButton()?.focus({ preventScroll: true }), FOCUS_MS);
    return growBar;
}

export function hideResults(): void {
    setHidden(elements.view, true);
}

/** Enter goes on. */
export function pressOnResults(key: string): boolean {
    if (key !== 'Enter') return false;
    nextButton()?.click();
    return true;
}
