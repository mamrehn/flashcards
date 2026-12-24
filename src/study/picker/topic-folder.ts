/**
 * A deck in the list: a tick box, its sign, the title with how its cards sit,
 * and behind it the categories with their types of cards.
 */
import { make, makeButton } from '../../shared/dom.ts';
import { deckIcon, icon } from '../../shared/icons.ts';
import { drawLevelBar } from '../level-bar.ts';
import type { LevelCount } from '../progress/knowledge.ts';
import { categoriesIn, sortCategories, type Topic, typesIn } from '../topics.ts';
import { cardCount } from '../wording.ts';
import { CategoryRow } from './category-row.ts';
import type { DeckSelection } from './deck-selection.ts';

export interface TopicFolderOptions {
    readonly topic: Topic;
    /** Unique on the page. */
    readonly id: string;
    /** What the deck is about, to choose its sign. */
    readonly words: string;
    readonly count: LevelCount;
    readonly selection: DeckSelection;
    readonly isOpen: boolean;
    readonly onToggle: (isOpen: boolean) => void;
    /** Something was chosen or left out. */
    readonly onChange: () => void;
    readonly onDelete: () => unknown;
}

/** The title, and below it how the cards sit. */
function titleBlock({ topic, count }: TopicFolderOptions): HTMLElement {
    const block = make('span', 'topic-title-block', make('span', 'topic-title', topic.title));
    if (count.fresh === count.total) {
        block.append(make('span', 'topic-subtitle', `${cardCount(count.total)}, noch neu`));
        return block;
    }
    const bar = make('span', 'level-bar');
    drawLevelBar(bar, count);
    const sitting = `${count.levels[3]} von ${count.total} sitzen`;
    block.append(bar, make('span', 'topic-subtitle', sitting));
    return block;
}

export class TopicFolder {
    readonly element: HTMLElement;
    readonly #options: TopicFolderOptions;
    readonly #checkbox = make('input', 'topic-checkbox');
    readonly #toggle: HTMLButtonElement;
    readonly #categories: readonly string[];
    readonly #rows: readonly CategoryRow[];

    constructor(options: TopicFolderOptions) {
        this.#options = options;
        const { topic, selection, id, words, isOpen, onChange, onDelete, onToggle } = options;
        this.#checkbox.type = 'checkbox';
        this.#checkbox.setAttribute('aria-label', `${topic.title} auswählen`);
        this.#checkbox.addEventListener('change', () => {
            selection.setTopic(topic, this.#checkbox.checked);
            this.refresh();
            onChange();
        });

        this.#toggle = makeButton(
            'topic-toggle',
            [
                deckIcon(words, 34),
                titleBlock(options),
                make('span', 'deck-chevron', icon('down', 20)),
            ],
            () => {
                const shouldOpen = !this.element.classList.contains('expanded');
                this.#setOpen(shouldOpen);
                onToggle(shouldOpen);
            }
        );
        this.#toggle.setAttribute('aria-controls', id);

        const categories = sortCategories(categoriesIn(topic.cards));
        this.#categories = categories.map(({ name }) => name);
        const hasTypes = typesIn(topic.cards).size > 1;
        this.#rows = categories.map(
            (category) =>
                new CategoryRow(category, {
                    hasTypes,
                    isSelected: () => selection.hasCategory(topic, category.name),
                    isTypeOn: (type) => selection.hasType(topic, category.name, type),
                    onSelect: (isSelected) => {
                        selection.setCategory(topic, category.name, isSelected);
                        this.refresh();
                        onChange();
                    },
                    onToggleType: (type) => {
                        selection.toggleType(topic, category.name, type);
                        onChange();
                    },
                })
        );
        const remove = makeButton('link-btn', [icon('trash', 18), 'Deck löschen'], onDelete);
        const panel = make(
            'div',
            'topic-categories',
            ...this.#rows.map(({ element }) => element),
            make('div', 'topic-tools', remove)
        );
        panel.id = id;

        const header = make(
            'div',
            'topic-header',
            make('label', 'topic-check', this.#checkbox),
            this.#toggle
        );
        this.element = make('div', 'topic-folder', header, panel);
        this.#setOpen(isOpen);
        this.refresh();
    }

    get topic(): Topic {
        return this.#options.topic;
    }

    /** Shows what is selected. */
    refresh(): void {
        const { selection, topic } = this.#options;
        for (const row of this.#rows) row.refresh();
        const selected = this.#categories.filter((name) => selection.hasCategory(topic, name));
        this.#checkbox.checked = selected.length > 0 && selected.length === this.#categories.length;
        this.#checkbox.indeterminate =
            selected.length > 0 && selected.length < this.#categories.length;
    }

    #setOpen(isOpen: boolean): void {
        this.element.classList.toggle('expanded', isOpen);
        this.#toggle.setAttribute('aria-expanded', String(isOpen));
    }
}
