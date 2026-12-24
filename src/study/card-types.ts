/** What the types of cards are called wherever a deck is described. */
import type { CardType } from '../deck/card.ts';
import type { TypeIconName } from '../shared/icons.ts';

export interface TypeInfo {
    readonly type: CardType;
    readonly name: string;
    readonly icon: TypeIconName;
}

export const CARD_TYPES: readonly TypeInfo[] = [
    { type: 'mc', name: 'Multiple Choice', icon: 'mc' },
    { type: 'text', name: 'Freitext', icon: 'text' },
    { type: 'matching', name: 'Zuordnen', icon: 'match' },
    { type: 'identify', name: 'Erkennen', icon: 'other' },
];
