/** The cards of a deck, as they are after parse-card.ts let them in. */

interface CardBase {
    /** Also the key of a card's progress, so it is unique within its deck. */
    readonly question: string;
    readonly categories?: readonly string[];
    readonly explanation?: string;
    /** A code snippet that belongs to the question. */
    readonly code?: string;
    /** For highlight.js: "python", "csharp" or an alias such as "cs". */
    readonly codeLanguage?: string;
    /** More right answers than the obvious one. */
    readonly accept?: readonly string[];
}

/** Free text. */
export interface TextCard extends CardBase {
    readonly answer: string;
}

/** Multiple choice; several options can be right. */
export interface ChoiceCard extends CardBase {
    readonly options: readonly string[];
    /** Indices of the right options. */
    readonly correct: readonly number[];
    /** Why an option is right or wrong, by its index. */
    readonly explanations?: Readonly<Record<string, string>>;
}

export interface MatchingPair {
    /** Null: a distractor that belongs to nothing. */
    readonly left: string | null;
    readonly right: string;
}

export interface MatchingCard extends CardBase {
    readonly pairs: readonly MatchingPair[];
}

/** How an "identify" card can be asked, from recognising to knowing by heart. */
export type IdentifyMode = 'recall' | 'recallPart' | 'pickLabel' | 'pickMedia';

/** What the cards of one roster share (the `set` block of a deck file). */
export interface IdentifySet {
    readonly prompt: string;
    /** The labels that make up the full name, in order. */
    readonly labelParts: readonly string[];
    /** What counts when the name is typed. */
    readonly accept: 'full' | 'allParts' | 'anyPart';
    readonly modes: readonly IdentifyMode[];
    readonly distractors: number;
    readonly mediaKind: string;
}

/** Someone or something to recognise: a picture and its name. */
export interface IdentifyCard extends CardBase {
    readonly type: 'identify';
    readonly labels: Readonly<Record<string, string>>;
    /**
     * Null: a name without a picture. It is never asked, but it still serves as
     * a distractor for the others.
     */
    readonly media: string | null;
    readonly identify: IdentifySet;
}

export type Card = TextCard | ChoiceCard | MatchingCard | IdentifyCard;
export type CardType = 'mc' | 'text' | 'matching' | 'identify';

export const isIdentifyCard = (card: Card): card is IdentifyCard => 'labels' in card;
export const isMatchingCard = (card: Card): card is MatchingCard => 'pairs' in card;
export const isChoiceCard = (card: Card): card is ChoiceCard => 'options' in card;

export function cardType(card: Card): CardType {
    if (isIdentifyCard(card)) return 'identify';
    if (isMatchingCard(card)) return 'matching';
    return isChoiceCard(card) ? 'mc' : 'text';
}

/** A name without a picture, see IdentifyCard.media. */
export function isPoolOnly(card: Card): boolean {
    return isIdentifyCard(card) && card.media === null;
}

/** Indentation is kept (it is Python syntax); trailing blank lines are dropped. */
export function cardCode({ code = '' }: Card): string {
    return code.trimEnd();
}

/** The labels of a card that belong to its name, in order. */
export function labelParts(
    labels: IdentifyCard['labels'],
    { labelParts: keys }: Pick<IdentifySet, 'labelParts'>
): string[] {
    return keys.map((key) => labels[key]?.trim() ?? '').filter(Boolean);
}

/** The full name on an identify card, e.g. "Ada Lovelace". */
export function canonicalLabel({
    labels,
    identify,
    question,
}: Pick<IdentifyCard, 'labels' | 'identify' | 'question'>): string {
    return labelParts(labels, identify).join(' ') || question.trim() || (labels['name'] ?? '');
}
