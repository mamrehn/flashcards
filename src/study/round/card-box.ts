/** The box of index cards at the end of a round: four compartments, one for each level. */
import { make } from '../../shared/dom.ts';
import { type LevelCount, LEVEL_WORDS } from '../progress/knowledge.ts';

/** So many cards make one bundle. */
const BUNDLE = 10;
const BUNDLE_PX = 28;
const CARD_PX = 7;
const MAX_PILE_PX = 150;
const MAX_PILES = 4;
/** However many cards there are, all have landed after about half a second. */
const MAX_DELAY_MS = 45;
const LANDING_MS = 560;

const bundlesIn = (count: number): number => Math.floor(count / BUNDLE);
const singlesIn = (count: number): number => count % BUNDLE;

/** Side by side as soon as one pile would be too high. */
function pileCount(count: number): number {
    const singles = singlesIn(count) * CARD_PX;
    let piles = 1;
    while (
        piles < MAX_PILES &&
        Math.ceil(bundlesIn(count) / piles) * BUNDLE_PX + singles > MAX_PILE_PX
    ) {
        piles++;
    }
    return piles;
}

/** How high each pile is, the first ones one higher. */
function pileHeights(count: number): number[] {
    const bundles = bundlesIn(count);
    if (bundles === 0) return [];
    const piles = pileCount(count);
    return Array.from(
        { length: piles },
        (_, pile) => Math.floor(bundles / piles) + (pile < bundles % piles ? 1 : 0)
    );
}

export function fillCardBox(box: HTMLElement, { levels, total }: LevelCount): void {
    const pieces = levels.reduce((sum, count) => sum + bundlesIn(count) + singlesIn(count), 0);
    const delay = Math.min(MAX_DELAY_MS, LANDING_MS / Math.max(pieces, 1));
    let landed = 0;
    /** They land one after the other. */
    const piece = (level: number, className: string, ...content: Node[]): HTMLElement => {
        const element = make('i', className, ...content);
        element.dataset['level'] = String(level);
        element.style.animationDelay = `${Math.round(landed * delay)}ms`;
        landed++;
        return element;
    };

    const parts = levels.map((count, level) => {
        const piles = pileHeights(count).map((height) =>
            make(
                'span',
                '',
                ...Array.from({ length: height }, () =>
                    piece(level, 'box-ten', make('b', '', String(BUNDLE)))
                )
            )
        );
        const singles = Array.from({ length: singlesIn(count) }, () => piece(level, 'box-one'));
        const part = make(
            'div',
            'box-part',
            make('div', 'box-cards', ...singles, make('div', 'box-bundles', ...piles)),
            make('div', 'box-label', LEVEL_WORDS[level] ?? '', make('b', '', String(count)))
        );
        part.dataset['level'] = String(level);
        return part;
    });
    box.replaceChildren(...parts);
    const contents = levels.map((count, level) => `${LEVEL_WORDS[level] ?? ''} ${count}`);
    box.setAttribute('aria-label', `Karteikasten mit ${total} Karten: ${contents.join(', ')}`);
}
