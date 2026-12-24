/**
 * Which topics of the loaded questions are played.
 *
 * @pure
 */
import { type QuizCard, topicsOf } from '../quiz-card.ts';

export interface TopicChoice {
    /** Null: the questions without a topic. */
    readonly topic: string | null;
    readonly count: number;
    readonly isSelected: boolean;
}

type Topic = TopicChoice['topic'];

/** A question counts for each of its topics. */
function topicKeys(card: QuizCard): readonly Topic[] {
    const topics = topicsOf(card);
    return topics.length > 0 ? topics : [null];
}

export class TopicFilter {
    #counts: ReadonlyMap<Topic, number> = new Map();
    #selected: ReadonlySet<Topic> = new Set();

    get choices(): TopicChoice[] {
        const choices = Array.from(this.#counts, ([topic, count]) => ({
            topic,
            count,
            isSelected: this.#selected.has(topic),
        }));
        // Those without a topic come last.
        return [
            ...choices.filter(({ topic }) => topic !== null),
            ...choices.filter(({ topic }) => topic === null),
        ];
    }

    /** The names of the selected topics, for the players in the waiting room. */
    get names(): string[] {
        return this.choices
            .filter(({ isSelected }) => isSelected)
            .map(({ topic }) => topic)
            .filter((topic) => topic !== null);
    }

    get isAllSelected(): boolean {
        return this.#counts.size > 0 && this.#selected.size === this.#counts.size;
    }

    /**
     * New topics are selected, those the teacher has seen already stay as they
     * are. A single topic is no choice and not shown as one, so it is selected.
     */
    update(cards: readonly QuizCard[]): void {
        const before = this.#counts;
        const counts = new Map<Topic, number>();
        const topics = cards.flatMap((card) => topicKeys(card));
        for (const topic of topics) {
            counts.set(topic, (counts.get(topic) ?? 0) + 1);
        }
        this.#counts = counts;
        this.#selected = new Set(
            [...counts.keys()].filter(
                (topic) => counts.size === 1 || !before.has(topic) || this.#selected.has(topic)
            )
        );
    }

    toggle(topic: Topic): void {
        const selected = new Set(this.#selected);
        if (!selected.delete(topic)) selected.add(topic);
        this.#selected = selected;
    }

    toggleAll(): void {
        this.#selected = new Set(this.isAllSelected ? [] : this.#counts.keys());
    }

    /** The cards that belong to at least one selected topic. */
    apply(cards: readonly QuizCard[]): QuizCard[] {
        return cards.filter((card) => topicKeys(card).some((topic) => this.#selected.has(topic)));
    }
}
