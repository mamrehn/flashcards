/**
 * How a picture card is asked: the better it is known, the harder.
 *
 * @pure
 */
import {
    canonicalLabel,
    type IdentifyCard,
    type IdentifyMode,
    labelParts,
} from '../../../deck/card.ts';
import { pickRandom, shuffled } from '../../../shared/random.ts';
import type { CardProgress } from '../../progress/card-progress.ts';

/** From this step on the name is typed, first with a part of it given. */
const CUED_FROM_STEP = 2;
const RECALL_FROM_STEP = 3;

/** How many wrong answers there are to choose from. */
const distractorCount = ({ identify }: IdentifyCard): number => Math.max(1, identify.distractors);

const hasPicture = ({ media }: IdentifyCard): boolean => media !== null;
const namePartsOf = ({ labels, identify }: IdentifyCard): string[] => labelParts(labels, identify);

/** What the deck allows and the card has enough for: names, pictures, siblings. */
function possibleModes(
    card: IdentifyCard,
    siblings: readonly IdentifyCard[]
): ReadonlySet<IdentifyMode> {
    const { modes } = card.identify;
    const wanted = new Set<IdentifyMode>(
        modes.length > 0 ? modes : ['recall', 'recallPart', 'pickLabel', 'pickMedia']
    );
    // Asking for the whole name includes asking for a part of it first.
    if (wanted.has('recall')) wanted.add('recallPart');
    if (namePartsOf(card).length < 2) wanted.delete('recallPart');
    const need = distractorCount(card);
    if (siblings.length < need) wanted.delete('pickLabel');
    const pictures = siblings.filter((sibling) => hasPicture(sibling));
    if (!hasPicture(card) || pictures.length < need) wanted.delete('pickMedia');
    return wanted;
}

/**
 * New and shaky cards are recognised among others, by name or by picture. A
 * card that sticks is typed: first the part of the name that is not given,
 * then the whole name.
 */
export function pickMode(
    card: IdentifyCard,
    siblings: readonly IdentifyCard[],
    { step, repetitions }: Pick<CardProgress, 'step' | 'repetitions'>
): IdentifyMode {
    const possible = possibleModes(card, siblings);
    const canCue = possible.has('recallPart');
    const recallFrom = canCue ? RECALL_FROM_STEP : CUED_FROM_STEP;
    if (possible.has('recall') && step >= recallFrom) return 'recall';
    if (canCue && step >= CUED_FROM_STEP) return 'recallPart';
    const [first, second] = (['pickLabel', 'pickMedia'] as const).filter((mode) =>
        possible.has(mode)
    );
    if (first && second) {
        return pickRandom(repetitions % 2 === 0 ? [first, second] : [second, first]);
    }
    if (first) return first;
    return canCue ? 'recallPart' : 'recall';
}

/**
 * The right card and some wrong ones, mixed. Wrong ones that share a category
 * with it are harder to tell apart, so they come first.
 */
export function choicesFor(
    card: IdentifyCard,
    siblings: readonly IdentifyCard[],
    mode: 'pickLabel' | 'pickMedia'
): IdentifyCard[] {
    const usable = mode === 'pickMedia' ? siblings.filter((other) => hasPicture(other)) : siblings;
    const own = new Set(card.categories);
    const isNear = ({ categories = [] }: IdentifyCard): boolean =>
        categories.some((category) => own.has(category));
    const near = shuffled(usable.filter((other) => isNear(other)));
    const far = shuffled(usable.filter((other) => !isNear(other)));
    return shuffled([card, ...[...near, ...far].slice(0, distractorCount(card))]);
}

/** The part of the name that is given: "Lovelace". */
export function cueOf(card: IdentifyCard): string {
    return namePartsOf(card).slice(1).join(' ');
}

/** What counts as right when the name is typed. */
export function namesOf(card: IdentifyCard, mode: IdentifyMode): string[] {
    const parts = namePartsOf(card);
    const others = card.accept ?? [];
    // The part that was given does not count.
    if (mode === 'recallPart') {
        return [...parts.slice(0, 1), canonicalLabel(card), ...others];
    }
    const alternatives = {
        full: [],
        allParts: [parts.toReversed().join(' ')],
        anyPart: parts,
    }[card.identify.accept];
    return [parts.join(' '), ...alternatives, ...others];
}
