/**
 * The end of the quiz on the phone: the own place (the board shows the five in
 * front), what went well, and what the class did together.
 */
import type { ResultMessage, TeamResult } from '../../../server/src/protocol.ts';
import { byId, make, setHidden } from '../../shared/dom.ts';
import { levelMark } from '../../shared/icons.ts';
import { pointsText } from '../wording.ts';
import { byTopic, countScored, type OwnRound, type OwnTopic } from './own-rounds.ts';
import { tallyBars } from './tally-bars.ts';

const elements = {
    avatar: byId('final-avatar', HTMLElement),
    headline: byId('final-headline', HTMLElement),
    line: byId('final-line', HTMLElement),
    topics: byId('final-topics', HTMLElement),
    topicList: byId('final-topics-list', HTMLElement),
    team: byId('final-team', HTMLElement),
    playAgain: byId('play-again-btn', HTMLButtonElement),
};

/** Up to here the place is the best news. */
const FRONT_PLACES = 10;
/** More bars than this don't fit into a line. */
const SHOWN_ROUNDS = 8;

export interface FinalResult {
    readonly result: ResultMessage;
    readonly score: number;
    readonly rounds: readonly OwnRound[];
}

/**
 * The better news first: the place in front, the own answers further back.
 * With points on only a few questions neither of them is, and the place is
 * left out.
 */
function goodNews({ result, rounds }: FinalResult): string[] {
    const scored = countScored(rounds);
    const hits = scored > 1 ? `${scored}-mal gepunktet` : '';
    const rank = result.place?.rank;
    const place = rank === undefined ? '' : `Platz ${rank}`;
    if (rank !== undefined && rank <= FRONT_PLACES) return [place, hits];
    return scored < rounds.length / 3 ? ['Geschafft!', hits] : [hits, place];
}

function topicRow({ name, rounds }: OwnTopic): HTMLLIElement {
    const text = `${countScored(rounds)} von ${rounds.length} gepunktet`;
    const row = make('li', '', make('span', '', name));
    if (rounds.length > SHOWN_ROUNDS) row.append(make('span', '', text));
    else row.append(tallyBars(rounds), make('span', 'sr-only', text));
    return row;
}

function showTeam(team: TeamResult | undefined): void {
    setHidden(elements.team, !team);
    if (!team) return;
    const isReached = team.goal !== null && team.percent >= team.goal;
    elements.team.classList.toggle('reached', isReached);
    elements.team.replaceChildren(
        ...(isReached
            ? [levelMark(3, 30, 'check'), make('span', '', 'Klassenziel geschafft!')]
            : [make('span', '', `Gemeinsam ${team.percent} % richtig`)])
    );
}

/** While the winners are being honoured: nothing on the phone gives them away. */
export function showBeforePodium(avatar: string): void {
    elements.avatar.textContent = avatar;
    elements.headline.classList.add('calm');
    elements.headline.textContent = 'Gleich kommt die Siegerehrung';
    elements.line.textContent = 'Schau zur Tafel.';
    for (const element of [elements.topics, elements.team, elements.playAgain]) {
        setHidden(element, true);
    }
}

export function showFinalResult(avatar: string, final: FinalResult): void {
    const { result, score, rounds } = final;
    const [headline = 'Geschafft!', ...details] = goodNews(final).filter(Boolean);
    if (score >= 1) details.push(pointsText(score));
    elements.avatar.textContent = avatar;
    elements.headline.classList.remove('calm');
    elements.headline.textContent = headline;
    elements.line.textContent = details.join(', ') || 'Danke fürs Mitspielen!';
    // A list of empty bars cheers nobody up.
    setHidden(elements.topics, countScored(rounds) === 0);
    elements.topicList.replaceChildren(...byTopic(rounds).map((topic) => topicRow(topic)));
    showTeam(result.team);
    setHidden(elements.playAgain, false);
}
