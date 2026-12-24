/**
 * How well each category sits. That is a level students can act on
 * ("Subnetting sitzt noch nicht"), and one library deck is often all they have.
 *
 * @pure
 */
import type { DeckCard } from '../../deck-card.ts';
import { goalFor, type Knowledge } from '../../progress/knowledge.ts';
import { categoriesIn, type Topic, UNCATEGORIZED } from '../../topics.ts';

const MAX_LISTED = 6;
const MAX_PRACTISED = 3;

export interface WeakSpot {
    readonly label: string;
    /** In percent; so is the goal. */
    readonly percent: number;
    readonly goal: number;
    readonly cards: readonly DeckCard[];
}

export interface WeakSpots {
    /** The weakest first; empty when nothing was practised. */
    readonly spots: readonly WeakSpot[];
    /** Those worth practising now: the lowest three below their goal. */
    readonly worst: readonly WeakSpot[];
    /** What the button for these says. */
    readonly action: string;
}

function labelOf(topic: string, category: string, isOneTopic: boolean): string {
    if (category === UNCATEGORIZED) return isOneTopic ? 'Allgemein' : topic;
    return isOneTopic ? category : `${topic}: ${category}`;
}

/** @param knowledgeOf - of a set of cards */
export function findWeakSpots(
    topics: readonly Topic[],
    knowledgeOf: (cards: readonly DeckCard[]) => Knowledge
): WeakSpots {
    // Categories merge across the files of one topic, but not across topics.
    const practised = topics
        .flatMap((topic) => categoriesIn(topic.cards).map((category) => ({ topic, ...category })))
        .map((group) => ({ ...group, ...knowledgeOf(group.cards) }))
        .filter(({ attempted }) => attempted > 0);
    const isOneTopic = new Set(practised.map(({ topic }) => topic)).size <= 1;
    const spots = practised
        .toSorted((a, b) => a.percent - b.percent)
        .slice(0, MAX_LISTED)
        .map(({ topic, name, percent, cards }) => ({
            label: labelOf(topic.title, name, isOneTopic),
            percent,
            goal: goalFor(cards),
            cards,
        }));
    const worst = spots.filter(({ percent, goal }) => percent < goal).slice(0, MAX_PRACTISED);
    return { spots, worst, action: actionFor(worst.length, practised.length) };
}

function actionFor(worst: number, all: number): string {
    // When these are all there are, "the weakest" says nothing.
    if (worst === all) return 'Diese Karten üben';
    return worst === 1 ? 'Schwächstes Thema üben' : `Die ${worst} schwächsten Themen üben`;
}
