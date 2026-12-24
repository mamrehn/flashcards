/**
 * How well a set of cards is known: the numbers behind "Lernstand".
 *
 * @pure
 */
import { isIdentifyCard } from '../../deck/card.ts';
import type { Level } from '../../shared/level.ts';
import type { DeckCard } from '../deck-card.ts';
import { type CardProgress, knowledgeOf, levelOf } from './card-progress.ts';

/** How well a card sits, in words. */
export const LEVEL_WORDS = ['Üben', 'Wackelt', 'Fast', 'Sitzt'] as const satisfies Record<
    Level,
    string
>;

/** Which part of the cards has to sit for a deck to count as mastered, in percent. */
export const GOAL = 85;
/** To know a class means to know everyone. */
const IDENTIFY_GOAL = 95;

export function goalFor(cards: readonly DeckCard[]): number {
    const isRoster = cards.length > 0 && cards.every(({ card }) => isIdentifyCard(card));
    return isRoster ? IDENTIFY_GOAL : GOAL;
}

/** One entry for each card; undefined for one that was never practised. */
export type ProgressList = readonly (CardProgress | undefined)[];

export type LevelCounts = readonly [number, number, number, number];

export interface LevelCount {
    /** How many cards are at each level. */
    readonly levels: LevelCounts;
    /** How many were never practised. */
    readonly fresh: number;
    readonly total: number;
}

export function countLevels(list: ProgressList): LevelCount {
    const levels: [number, number, number, number] = [0, 0, 0, 0];
    let fresh = 0;
    for (const progress of list) {
        const level = levelOf(progress);
        if (level === null) fresh++;
        else levels[level]++;
    }
    return { levels, fresh, total: list.length };
}

export interface Knowledge {
    readonly percent: number;
    /** How many cards were practised at all. */
    readonly attempted: number;
    readonly total: number;
}

/** Cards that were never practised count as 0: the percentage only is full when all sit. */
export function knowledgeOfAll(list: ProgressList): Knowledge {
    const total = list.length;
    const sum = list.reduce((known, progress) => known + knowledgeOf(progress), 0);
    return {
        percent: total > 0 ? Math.round((sum / total) * 100) : 0,
        attempted: list.filter((progress) => progress && progress.history.length > 0).length,
        total,
    };
}
