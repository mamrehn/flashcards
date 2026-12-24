/**
 * What the student wants to practise: which categories of which topics, and
 * which types of cards in them.
 *
 * @pure
 */
import { cardType, type CardType } from '../../deck/card.ts';
import { isPlainObject } from '../../shared/json.ts';
import type { DeckCard } from '../deck-card.ts';
import { categoriesIn, categoriesOf, type Topic, typesIn } from '../topics.ts';

/** In no title and no category, so keys can't be mixed up. */
const SEPARATOR = '\0';

const keyOf = (...parts: readonly string[]): string => parts.join(SEPARATOR);

const textSet = (list: unknown): Set<string> =>
    new Set(Array.isArray(list) ? list.filter((entry) => typeof entry === 'string') : []);

export class DeckSelection {
    readonly #categories: Set<string>;
    /** Types are on unless they were switched off. */
    readonly #typesOff: Set<string>;

    /** @param saved - from an earlier visit, see toJson */
    constructor(saved: unknown) {
        const { categories, chipsOff } = isPlainObject(saved) ? saved : {};
        this.#categories = textSet(categories);
        this.#typesOff = textSet(chipsOff);
    }

    hasCategory({ title }: Topic, category: string): boolean {
        return this.#categories.has(keyOf(title, category));
    }

    setCategory({ title }: Topic, category: string, isSelected: boolean): void {
        const key = keyOf(title, category);
        if (isSelected) this.#categories.add(key);
        else this.#categories.delete(key);
    }

    /** With all its categories. */
    setTopic(topic: Topic, isSelected: boolean): void {
        for (const { name } of categoriesIn(topic.cards)) this.setCategory(topic, name, isSelected);
    }

    /** Only these topics: what was just imported is what the student wants to learn. */
    selectOnly(topics: readonly Topic[]): void {
        this.#categories.clear();
        for (const topic of topics) this.setTopic(topic, true);
    }

    hasType({ title }: Topic, category: string, type: CardType): boolean {
        return !this.#typesOff.has(keyOf(title, category, type));
    }

    toggleType(topic: Topic, category: string, type: CardType): void {
        const key = keyOf(topic.title, category, type);
        if (this.hasType(topic, category, type)) this.#typesOff.add(key);
        else this.#typesOff.delete(key);
    }

    /** The chosen cards of a topic. */
    cardsOf(topic: Topic): DeckCard[] {
        // With a single type there is nothing to switch: an old choice must not
        // leave cards out without anybody seeing it.
        const isMixed = typesIn(topic.cards).size > 1;
        return topic.cards.filter(({ card }) =>
            categoriesOf(card).some(
                (category) =>
                    this.hasCategory(topic, category) &&
                    (!isMixed || this.hasType(topic, category, cardType(card)))
            )
        );
    }

    toJson(): { categories: string[]; chipsOff: string[] } {
        return { categories: [...this.#categories], chipsOff: [...this.#typesOff] };
    }
}
