import type { MatchingLayout } from '../../../server/src/protocol.ts';
import { type Pair, Pairing, type Side } from '../../deck/pairing.ts';
import { make, makeButton } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { fitColumns } from '../pieces.ts';
import { reuseNote } from '../wording.ts';
import type { AnswerInput } from './answer-input.ts';

/** The relay takes no more. */
const MAX_PAIRS = 10;

/**
 * Matching: the pairs made so far as joined tiles, below them in two columns
 * what is still loose.
 */
export class MatchingInput implements AnswerInput {
    readonly hint = 'Erst links, dann rechts antippen';
    readonly #container: HTMLElement;
    readonly #tiles: readonly string[];
    readonly #layout: MatchingLayout;
    readonly #pairing: Pairing;
    readonly #onChange: () => void;

    constructor(
        container: HTMLElement,
        tiles: readonly string[],
        layout: MatchingLayout,
        onChange: () => void
    ) {
        this.#container = container;
        this.#tiles = tiles;
        this.#layout = layout;
        this.#pairing = new Pairing({ ...layout, tileCount: tiles.length, maxPairs: MAX_PAIRS });
        this.#onChange = onChange;
        container.classList.remove('options-dense');
        fitColumns(container, tiles.slice(0, layout.left), tiles.slice(layout.left));
        this.#show();
    }

    get answer(): readonly number[] {
        return this.#pairing.pairs.flat();
    }

    #show(): void {
        const { pairs, canPairMore } = this.#pairing;
        const parts: HTMLElement[] = [];
        if (pairs.length > 0) {
            const rows = pairs.map((pair) => this.#pairRow(pair));
            parts.push(make('ul', 'match-pairs', ...rows));
        }
        if (canPairMore) {
            const columns = [this.#column('Begriff', 'left'), this.#column('Passt zu', 'right')];
            parts.push(make('div', 'match-cols', ...columns));
        }
        const count = `${pairs.length} von ${this.#layout.pairs} Paaren`;
        const note = reuseNote(this.#layout);
        parts.push(make('p', 'match-progress', note ? `${count}. ${note}` : count));
        this.#container.replaceChildren(...parts);
    }

    #change(): void {
        this.#show();
        this.#onChange();
    }

    /** The knot between the two parts them again. */
    #pairRow(pair: Pair): HTMLLIElement {
        const [term, assignment] = pair;
        const [left = '', right = ''] = [this.#tiles[term], this.#tiles[assignment]];
        const knot = makeButton('match-unlink', [make('span', '', icon('cross', 14, 3))], () => {
            this.#pairing.unpair(pair);
            this.#change();
            this.#focus('.match-unlink, .match-item');
        });
        knot.setAttribute('aria-label', `Paar lösen: ${left} und ${right}`);
        return make(
            'li',
            'match-pair',
            make('span', 'match-tile', left),
            knot,
            make('span', 'match-tile', right)
        );
    }

    #column(title: string, side: Side): HTMLElement {
        const tiles = this.#pairing.loose(side).map((index) => this.#tile(side, index));
        return make('div', 'match-col', make('p', 'match-col-title', title), ...tiles);
    }

    #tile(side: Side, index: number): HTMLButtonElement {
        const isSelected = this.#pairing.isSelected(side, index);
        const button = makeButton(
            `match-item${isSelected ? ' selected' : ''}`,
            [this.#tiles[index] ?? ''],
            () => {
                this.#pick(side, index);
            }
        );
        button.dataset['side'] = side;
        button.dataset['index'] = String(index);
        button.setAttribute('aria-pressed', String(isSelected));
        return button;
    }

    #pick(side: Side, index: number): void {
        const hadFocus = this.#container.contains(document.activeElement);
        this.#pairing.pick(side, index);
        this.#change();
        if (!hadFocus) return;
        this.#focus(
            `.match-item[data-side="${side}"][data-index="${index}"]`,
            '.match-item, .match-unlink'
        );
    }

    /** All tiles are made anew: the keyboard goes on at the first of these. */
    #focus(...selectors: readonly string[]): void {
        const target = selectors
            .map((selector) => this.#container.querySelector<HTMLElement>(selector))
            .find((element) => element !== null);
        target?.focus({ preventScroll: true });
    }
}
