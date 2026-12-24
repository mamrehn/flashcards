/** Which decks the library shows: a text search and filters that narrow each other. */
import type { DeckMeta } from '../deck/deck.ts';
import type { LibraryDeck } from '../deck/library-manifest.ts';

export type FacetKey = keyof DeckMeta | 'categories';

export interface Facet {
    readonly key: FacetKey;
    readonly label: string;
    readonly isOpenAtFirst: boolean;
}

/** In the order of the panel. The class level is not here: it has chips of its own. */
export const FACETS: readonly Facet[] = [
    { key: 'institution', label: 'Schulart', isOpenAtFirst: true },
    { key: 'program', label: 'Bildungsgang', isOpenAtFirst: true },
    { key: 'subject', label: 'Fach', isOpenAtFirst: true },
    { key: 'learningUnit', label: 'Lerneinheit', isOpenAtFirst: true },
    // Often one entry per chapter: this long list would push the others away.
    { key: 'categories', label: 'Themen', isOpenAtFirst: false },
];

const SEARCHED_META: readonly (keyof DeckMeta)[] = [
    'institution',
    'program',
    'subject',
    'gradeLevel',
    'learningUnit',
    'description',
    'author',
];

function facetValues(deck: LibraryDeck, key: FacetKey): string[] {
    if (key === 'categories') return deck.categories.map(({ name }) => name).filter(Boolean);
    const value = deck.meta?.[key];
    return value ? [value] : [];
}

function matchesText({ title, categories, meta }: LibraryDeck, needle: string): boolean {
    const texts = [
        title,
        ...categories.map(({ name }) => name),
        ...SEARCHED_META.map((field) => meta?.[field] ?? ''),
    ];
    return texts.some((text) => text.toLowerCase().includes(needle));
}

const byAlphabet = (a: string, b: string): number => a.localeCompare(b, 'de');

/** Class levels as numbers (8 < 10 < 11), everything else by the alphabet. */
export function sortFacetValues(key: FacetKey, values: Iterable<string>): string[] {
    if (key !== 'gradeLevel') return [...values].toSorted(byAlphabet);
    return [...values].toSorted((a, b) => {
        const difference = Number.parseInt(a, 10) - Number.parseInt(b, 10);
        return difference || byAlphabet(a, b);
    });
}

export class LibraryFilter {
    readonly #decks: readonly LibraryDeck[];
    #text = '';
    /** Only facets with a selection are in here. */
    readonly #selected = new Map<FacetKey, Set<string>>();

    constructor(decks: readonly LibraryDeck[]) {
        this.#decks = decks;
    }

    get isActive(): boolean {
        return this.#text !== '' || this.#selected.size > 0;
    }

    get total(): number {
        return this.#decks.length;
    }

    /** The decks that pass everything that is set. */
    get visible(): LibraryDeck[] {
        return this.#decks.filter((deck) => this.#matches(deck));
    }

    set text(text: string) {
        this.#text = text.trim().toLowerCase();
    }

    selected(key: FacetKey): ReadonlySet<string> {
        return this.#selected.get(key) ?? new Set();
    }

    /** How many values are chosen, over all facets. */
    get selectionSize(): number {
        return [...this.#selected.values()].reduce((sum, { size }) => sum + size, 0);
    }

    /** Every value that occurs in the library. */
    allValues(key: FacetKey): string[] {
        return sortFacetValues(key, new Set(this.#decks.flatMap((deck) => facetValues(deck, key))));
    }

    /**
     * How many decks would be left with each value of a facet, given everything
     * else that is set. Its own selection is left out, so the other values stay
     * within reach.
     */
    countsFor(key: FacetKey): Map<string, number> {
        const counts = new Map<string, number>();
        for (const deck of this.#decks.filter((candidate) => this.#matches(candidate, key))) {
            for (const value of facetValues(deck, key)) {
                counts.set(value, (counts.get(value) ?? 0) + 1);
            }
        }
        return counts;
    }

    select(key: FacetKey, values: Iterable<string>): void {
        const selection = new Set(values);
        if (selection.size > 0) this.#selected.set(key, selection);
        else this.#selected.delete(key);
    }

    toggle(key: FacetKey, value: string, isSelected: boolean): void {
        const others = [...this.selected(key)].filter((other) => other !== value);
        this.select(key, isSelected ? [...others, value] : others);
    }

    clearFacets(): void {
        this.#selected.clear();
    }

    /** Within a facet one of the chosen values is enough. */
    #matches(deck: LibraryDeck, ignored?: FacetKey): boolean {
        return (
            matchesText(deck, this.#text) &&
            [...this.#selected].every(
                ([key, selection]) =>
                    key === ignored || facetValues(deck, key).some((value) => selection.has(value))
            )
        );
    }
}
