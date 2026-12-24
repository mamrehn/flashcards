/** "Karten verwalten": every practised card, by how well it sits. */
import { uiConfirm, uiPrompt } from '../../../shared/dialog.ts';
import { byId, make, onClick } from '../../../shared/dom.ts';
import type { Level } from '../../../shared/level.ts';
import { type DeckCard, parseKey } from '../../deck-card.ts';
import { showError, showMessage } from '../../messages.ts';
import { levelOf } from '../../progress/card-progress.ts';
import { filedUnder } from '../../progress/filing.ts';
import { LEVEL_WORDS } from '../../progress/knowledge.ts';
import type { RoundSource } from '../../round/round.ts';
import type { StudyData } from '../../study-data.ts';
import { cardCount } from '../../wording.ts';
import { LevelGroupView } from './level-group-view.ts';
import { groupByLevel, inPracticeOrder, type ManagedCard, playableCards } from './managed-cards.ts';

const elements = {
    list: byId('sr-buckets-display', HTMLElement),
    start: byId('start-selected-buckets', HTMLButtonElement),
    selectAll: byId('select-all-buckets', HTMLButtonElement),
    selectNone: byId('deselect-all-buckets', HTMLButtonElement),
    cleanUp: byId('cleanup-orphans-btn', HTMLButtonElement),
};

const LEVELS = [0, 1, 2, 3] as const;

export interface ManageEvents {
    readonly onPractise: (source: RoundSource) => void;
    readonly onRead: (cards: readonly DeckCard[], title: string) => void;
}

export class ManageView {
    readonly #data: StudyData;
    readonly #events: ManageEvents;
    #views: readonly LevelGroupView[] = [];
    #open: ReadonlySet<Level> = new Set();
    #selected: ReadonlySet<Level> = new Set();

    constructor(data: StudyData, events: ManageEvents) {
        this.#data = data;
        this.#events = events;
        onClick(elements.start, () => {
            this.#practise();
        });
        onClick(elements.selectAll, () => {
            this.#select(this.#views.map(({ group }) => group.level));
        });
        onClick(elements.selectNone, () => {
            this.#select([]);
        });
        onClick(elements.cleanUp, () => this.#cleanUp());
    }

    show(): void {
        const groups = groupByLevel(this.#cards);
        this.#views = groups.map((group) => {
            const { level } = group;
            return new LevelGroupView({
                group,
                isOpen: this.#open.has(level),
                isSelected: this.#selected.has(level),
                onToggle: (isOpen) => {
                    this.#open = this.#with(this.#open, level, isOpen);
                },
                onSelect: (isSelected) => {
                    this.#selected = this.#with(this.#selected, level, isSelected);
                    this.#showSelection();
                },
                onRead: () => {
                    this.#read(level, playableCards(group.cards));
                },
                onMove: (card) => this.#move(card),
                onDelete: (card) => this.#delete(card),
            });
        });
        const empty = make(
            'div',
            'sr-empty-message',
            'Hier erscheinen deine Karten, sobald du die ersten geübt hast.'
        );
        elements.list.replaceChildren(
            ...(groups.length === 0 ? [empty] : this.#views.map(({ element }) => element))
        );
        // A level that has run empty is not chosen any more.
        this.#select(groups.map(({ level }) => level).filter((level) => this.#selected.has(level)));
    }

    get #cards(): ManagedCard[] {
        return this.#data.progress.entries.map(([key, progress]) => ({
            key,
            question: parseKey(key)?.question ?? '',
            progress,
            deckCard: this.#data.decks.findCard(key),
        }));
    }

    #with(levels: ReadonlySet<Level>, level: Level, isIn: boolean): ReadonlySet<Level> {
        return new Set(LEVELS.filter((other) => (other === level ? isIn : levels.has(other))));
    }

    #select(levels: readonly Level[]): void {
        this.#selected = new Set(levels);
        for (const view of this.#views) view.select(this.#selected.has(view.group.level));
        this.#showSelection();
    }

    get #chosen(): DeckCard[] {
        const views = this.#views.filter(({ group }) => this.#selected.has(group.level));
        return inPracticeOrder(views.map(({ group }) => group));
    }

    #showSelection(): void {
        const { length } = this.#chosen;
        elements.start.disabled = length === 0;
        elements.start.textContent =
            length === 0 ? 'Ausgewählte Karten üben' : `${cardCount(length)} üben`;
    }

    #practise(): void {
        this.#events.onPractise({ kind: 'levels', decks: [], cards: this.#chosen });
    }

    #read(level: Level, cards: readonly DeckCard[]): void {
        if (cards.length === 0) {
            showMessage('Hier sind gerade keine Karten.');
            return;
        }
        this.#events.onRead(cards, `${LEVEL_WORDS[level]} — ${cardCount(cards.length)}`);
    }

    async #move({ key, progress }: ManagedCard): Promise<void> {
        const words = LEVEL_WORDS.map((word, level) => `${level + 1} = ${word}`).join(', ');
        const current = String((levelOf(progress) ?? 0) + 1);
        const input = await uiPrompt(`Wie gut sitzt die Karte?\n${words}`, current, {
            confirmText: 'Verschieben',
        });
        if (input === null) return;
        const level = LEVELS.find((other) => other + 1 === Number.parseInt(input, 10));
        if (level === undefined) {
            showError(`Bitte gib eine Zahl von 1 bis ${LEVELS.length} ein.`);
            return;
        }
        // Another tab may have saved newer answers, or removed the card.
        const latest = this.#data.progress.get(key);
        if (!latest) {
            showError('Karte wurde nicht gefunden.');
            return;
        }
        this.#data.progress.set(key, filedUnder(latest, level, new Date()));
        this.show();
        showMessage(`Karte zu „${LEVEL_WORDS[level]}“ verschoben.`);
    }

    async #delete({ key }: ManagedCard): Promise<void> {
        const isConfirmed = await uiConfirm(
            'Diese Karte aus der Wiederholung entfernen? Ihr Lernfortschritt wird gelöscht.',
            { confirmText: 'Entfernen', danger: true }
        );
        if (!isConfirmed) return;
        this.#data.progress.remove([key]);
        this.show();
        showMessage('Karte aus der Wiederholung entfernt.');
    }

    /** Forgets cards whose deck was deleted or whose question has changed. */
    async #cleanUp(): Promise<void> {
        const gone = this.#cards.filter(({ deckCard }) => !deckCard).map(({ key }) => key);
        if (gone.length === 0) {
            showMessage('Keine verwaisten Einträge gefunden. Alles sauber!');
            return;
        }
        const isConfirmed = await uiConfirm(
            `${gone.length} verwaiste Einträge gefunden (gelöschte Decks oder geänderte Fragen). Jetzt entfernen?`,
            { confirmText: 'Entfernen', danger: true }
        );
        if (!isConfirmed) return;
        this.#data.progress.remove(gone);
        this.show();
        showMessage(`${gone.length} verwaiste Einträge entfernt.`);
    }
}
