/**
 * How the saved decks appear to the student. All files that share a name in
 * their meta data, such as those of one ZIP archive, are one deck on screen: a
 * topic. (There, "Thema" always means a category.)
 *
 * @pure
 */
import { type Card, cardType, type CardType, isPoolOnly } from '../deck/card.ts';
import type { Deck } from '../deck/deck.ts';
import type { SavedDecks } from '../deck/saved-decks.ts';
import { groupBy } from '../shared/group-by.ts';
import type { DeckCard } from './deck-card.ts';

/** The category of cards that have none. */
export const UNCATEGORIZED = '__uncategorized__';

export interface Topic {
    readonly title: string;
    readonly subtitle: string;
    /** The names of its decks. */
    readonly decks: readonly string[];
    /** Those that can be asked. */
    readonly cards: readonly DeckCard[];
}

/** The title of a deck: its topic, or else the name of its file. */
export function deckTitle(name: string, deck: Deck | undefined): string {
    return deck?.meta?.name?.trim() || name;
}

/** The cards that can be asked: names without a picture only help to mix the others up. */
export function askableCards(name: string, deck: Deck | undefined): DeckCard[] {
    return (deck?.cards ?? [])
        .filter((card) => !isPoolOnly(card))
        .map((card) => ({ card, deck: name }));
}

export function topicsOf(decks: SavedDecks): Topic[] {
    const names = groupBy(Object.keys(decks), (name) => deckTitle(name, decks[name]));
    return Array.from(names, ([title, members]) => {
        const { subject, learningUnit } = decks[members[0] ?? '']?.meta ?? {};
        return {
            title,
            subtitle: [subject, learningUnit].filter(Boolean).join(', '),
            decks: members,
            cards: members.flatMap((name) => askableCards(name, decks[name])),
        };
    });
}

export function categoriesOf({ categories = [] }: Card): readonly string[] {
    return categories.length > 0 ? categories : [UNCATEGORIZED];
}

export function typesIn(cards: readonly DeckCard[]): ReadonlySet<CardType> {
    return new Set(cards.map(({ card }) => cardType(card)));
}

export interface Category {
    readonly name: string;
    readonly cards: readonly DeckCard[];
}

/** In the order in which they first appear. */
export function categoriesIn(cards: readonly DeckCard[]): Category[] {
    const names = new Set(cards.flatMap(({ card }) => categoriesOf(card)));
    return Array.from(names, (name) => ({
        name,
        cards: cards.filter(({ card }) => categoriesOf(card).includes(name)),
    }));
}

/** In alphabetical order; the cards without a category come last. */
export function sortCategories(categories: readonly Category[]): Category[] {
    const isNamed = ({ name }: Category): boolean => name !== UNCATEGORIZED;
    return [
        ...categories
            .filter((category) => isNamed(category))
            .toSorted((a, b) => a.name.localeCompare(b.name, 'de')),
        ...categories.filter((category) => !isNamed(category)),
    ];
}

function matches({ title, subtitle, decks, cards }: Topic, term: string): boolean {
    const categories = cards.flatMap(({ card }) => card.categories ?? []);
    return [title, subtitle, ...decks, ...categories].some((text) =>
        text.toLowerCase().includes(term)
    );
}

/** The topics that have the term in their title, their files or their categories. */
export function searchTopics(topics: readonly Topic[], term: string): Topic[] {
    const wanted = term.trim().toLowerCase();
    return topics
        .filter((topic) => matches(topic, wanted))
        .toSorted((a, b) => a.title.localeCompare(b.title, 'de'));
}
