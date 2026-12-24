import type { MatchingCard } from '../../../deck/card.ts';
import { comparePairs, shareOf } from '../../../deck/grading.ts';
import { dealMatching, type MatchingDeal } from '../../../deck/matching.ts';
import { type Pair, Pairing, type Side } from '../../../deck/pairing.ts';
import { longestLine } from '../../../shared/code-text.ts';
import { widenColumn } from '../../../shared/columns.ts';
import { byId, make, makeButton, setHidden } from '../../../shared/dom.ts';
import { icon } from '../../../shared/icons.ts';
import { digitOf, type Exercise, type Result } from '../exercise.ts';
import { offerExplanation } from '../explanations.ts';
import { showMatchingResult } from './matching-result.ts';
import { groupPairs, type Run, runsOf } from './pair-groups.ts';
import { TileDrag } from './tile-drag.ts';

const container = byId('matching-container', HTMLElement);

const isSide = (side: string | undefined): side is Side => side === 'left' || side === 'right';

/** Without it, a tile that stays after pairing looks like a bug. */
function reuseHint({ reuseLeft, reuseRight }: MatchingDeal): string {
    if (!reuseLeft && !reuseRight) return '';
    let what = 'Begriffe und Zuordnungen';
    if (!reuseRight) what = 'Begriffe';
    else if (!reuseLeft) what = 'Zuordnungen';
    return `Hinweis: Einige ${what} können mehrfach vergeben werden.`;
}

/** The two columns, the pairs made so far above them, and a line below. */
class Table {
    readonly pairs = make('div', 'matching-paired-section');
    readonly left = make('div', 'matching-col');
    readonly right = make('div', 'matching-col');
    readonly loose = make(
        'div',
        'matching-unpaired-section',
        make(
            'div',
            'matching-col-headers',
            make('div', 'matching-col-header', 'Begriff'),
            make('div', 'matching-col-header', 'Passt zu')
        ),
        make('div', 'matching-unpaired-cols', this.left, this.right)
    );
    readonly prompt = make('div', 'matching-progress');

    layOut(hint: string): void {
        this.left.id = 'matching-left-col';
        this.right.id = 'matching-right-col';
        this.prompt.id = 'matching-progress';
        container.replaceChildren(
            ...(hint ? [make('div', 'matching-multi-hint', hint)] : []),
            this.pairs,
            this.loose,
            this.prompt
        );
        setHidden(container, false);
    }
}

/** Matching: tap two tiles one after the other, or drag one onto the other. */
export class MatchingExercise implements Exercise {
    readonly isTyped = false;
    readonly #card: MatchingCard;
    readonly #deal: MatchingDeal;
    readonly #pairing: Pairing;
    readonly #table = new Table();
    readonly #tiles: readonly HTMLElement[];
    readonly #drag: TileDrag;

    constructor(card: MatchingCard) {
        this.#card = card;
        this.#deal = dealMatching(card);
        const { tiles, left } = this.#deal;
        this.#pairing = new Pairing({ ...this.#deal, tileCount: tiles.length });
        this.#tiles = tiles.map((text, index) =>
            this.#makeTile(text, index < left ? 'left' : 'right', index)
        );
        this.#drag = new TileDrag({
            table: this.#table.loose,
            tileSelector: '.matching-item',
            canDrop: (tile, target) => {
                const pair = this.#pairOf(tile, target);
                return pair !== null && !this.#pairing.has(pair);
            },
            onDrop: (tile, target) => {
                const pair = this.#pairOf(tile, target);
                if (pair) this.#pairing.link(pair);
                this.#show();
            },
        });
        widenColumn(container, longestLine(tiles.slice(0, left)), longestLine(tiles.slice(left)));
        this.#table.layOut(reuseHint(this.#deal));
        this.#table.loose.addEventListener('keydown', ({ key }) => {
            if (key !== 'Escape' || this.#drag.isActive || !this.#pairing.selected) return;
            this.#pairing.clearSelection();
            this.#show();
        });
        this.#show();
    }

    /** Number keys: first the term, then its partner. */
    press(key: string): boolean {
        if (!this.#pairing.canPairMore) return false;
        const side = this.#pairing.selected?.side === 'left' ? 'right' : 'left';
        const index = this.#pairing.loose(side)[digitOf(key) - 1];
        if (index === undefined) return false;
        this.#pick(side, index);
        return true;
    }

    reveal(): Result {
        this.#drag.cancel();
        const { pairs } = this.#pairing;
        const comparison = comparePairs(this.#deal.solution, pairs);
        showMatchingResult(this.#deal, pairs, container);
        offerExplanation(this.#card.explanation);
        const { found, outOf } = comparison;
        return { score: shareOf(comparison), detail: `${found} von ${outOf} Paaren richtig` };
    }

    #makeTile(text: string, side: Side, index: number): HTMLElement {
        const tile = make('div', 'matching-item', text);
        tile.tabIndex = 0;
        tile.setAttribute('role', 'button');
        tile.setAttribute('aria-label', `${side === 'left' ? 'Begriff' : 'Zuordnung'}: ${text}`);
        tile.dataset['side'] = side;
        tile.dataset['index'] = String(index);
        tile.addEventListener('click', () => {
            this.#pick(side, index);
        });
        tile.addEventListener('keydown', (event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            this.#pick(side, index);
        });
        return tile;
    }

    /** Two tiles as a pair, unless they are of the same side. */
    #pairOf(...tiles: readonly [HTMLElement, HTMLElement]): Pair | null {
        const [first, second] = tiles.map(({ dataset }) => ({
            side: dataset['side'],
            index: Number(dataset['index']),
        }));
        if (!first || !second || !isSide(first.side) || first.side === second.side) return null;
        return first.side === 'left' ? [first.index, second.index] : [second.index, first.index];
    }

    #pick(side: Side, index: number): void {
        this.#pairing.pick(side, index);
        this.#show();
    }

    #textOf(index: number): string {
        return this.#deal.tiles[index] ?? '';
    }

    #show(): void {
        const { reuseLeft, reuseRight } = this.#deal;
        const { pairs, canPairMore } = this.#pairing;
        const groups =
            reuseLeft || reuseRight
                ? groupPairs(pairs)
                : pairs.toSorted(([a], [b]) => a - b).map((pair) => [pair]);
        this.#table.pairs.replaceChildren(...groups.map((group) => this.#pairGroup(group)));
        this.#showColumn('left');
        this.#showColumn('right');
        // Once a column is used up, what is left in the other is only clutter.
        setHidden(this.#table.loose, !canPairMore);
        this.#table.prompt.textContent = this.#prompt;
    }

    #showColumn(side: Side): void {
        const loose = this.#pairing.loose(side);
        const tiles = this.#tiles.filter((_, index) => loose.includes(index));
        for (const [position, tile] of tiles.entries()) {
            const isSelected = this.#pairing.isSelected(side, Number(tile.dataset['index']));
            tile.dataset['key'] = String(position + 1);
            tile.classList.toggle('selected', isSelected);
            tile.setAttribute('aria-pressed', String(isSelected));
        }
        this.#table[side].replaceChildren(...tiles);
    }

    /** What to do next, or how far it is. */
    get #prompt(): string {
        const { selected, pairs } = this.#pairing;
        if (selected) {
            const text = this.#textOf(selected.index);
            return selected.side === 'left' ? `Was passt zu „${text}“?` : `Wozu passt „${text}“?`;
        }
        return pairs.length === 0
            ? 'Tippe zwei passende Begriffe nacheinander an oder ziehe sie aufeinander.'
            : `${pairs.length} von ${this.#deal.solution.length} Zuordnungen`;
    }

    /** A grid with a row for each pair; a tile in several of them spans their rows. */
    #pairGroup(rows: readonly Pair[]): HTMLElement {
        const pill = (side: Side, { tile, start, length }: Run): HTMLElement => {
            const element = make('div', `matching-item paired match-${side}`, this.#textOf(tile));
            element.style.gridColumn = side === 'left' ? '1' : '3';
            element.style.gridRow = `${start + 1} / span ${length}`;
            return element;
        };
        const terms = runsOf(rows.map(([term]) => term));
        const assignments = runsOf(rows.map(([, assignment]) => assignment));
        return make(
            'div',
            'matching-paired-group',
            ...terms.map((run) => pill('left', run)),
            ...assignments.map((run) => pill('right', run)),
            ...rows.map((pair, row) => this.#unlinkButton(pair, row))
        );
    }

    #unlinkButton(pair: Pair, row: number): HTMLButtonElement {
        const knot = make('span', 'matching-knot', icon('cross', 13, 3.4));
        const button = makeButton('matching-unlink-btn', [knot], () => {
            if (this.#drag.isLifted) return;
            this.#pairing.unpair(pair);
            this.#show();
        });
        const [term, assignment] = pair;
        button.setAttribute(
            'aria-label',
            `Verknüpfung trennen: ${this.#textOf(term)} – ${this.#textOf(assignment)}`
        );
        button.style.gridColumn = '2';
        button.style.gridRow = String(row + 1);
        return button;
    }
}
