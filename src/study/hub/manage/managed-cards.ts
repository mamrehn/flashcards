/**
 * All practised cards by how well they sit, also those whose deck is gone.
 *
 * @pure
 */
import type { Level } from '../../../shared/level.ts';
import type { DeckCard } from '../../deck-card.ts';
import { type CardProgress, levelOf } from '../../progress/card-progress.ts';

export interface ManagedCard {
    /** Under which its progress is saved. */
    readonly key: string;
    readonly question: string;
    readonly progress: CardProgress;
    /** Undefined when it is in no deck any more: then it can only be removed. */
    readonly deckCard: DeckCard | undefined;
}

export interface LevelGroup {
    readonly level: Level;
    readonly cards: readonly ManagedCard[];
}

const levelOfCard = ({ progress }: ManagedCard): Level => levelOf(progress) ?? 0;

/** What needs practice comes first; levels without cards are left out. */
export function groupByLevel(cards: readonly ManagedCard[]): LevelGroup[] {
    return ([0, 1, 2, 3] as const)
        .map((level) => ({
            level,
            cards: cards.filter((card) => levelOfCard(card) === level),
        }))
        .filter((group) => group.cards.length > 0);
}

export const playableCards = (cards: readonly ManagedCard[]): DeckCard[] =>
    cards.map(({ deckCard }) => deckCard).filter((card) => card !== undefined);

/** The weakest level first; within a level, the card that has waited longest. */
export function inPracticeOrder(groups: readonly LevelGroup[]): DeckCard[] {
    return groups
        .toSorted((a, b) => a.level - b.level)
        .flatMap(({ cards }) =>
            playableCards(
                cards.toSorted(
                    (a, b) => a.progress.nextReview.getTime() - b.progress.nextReview.getTime()
                )
            )
        );
}
