/** All that this device knows: the decks, the progress of their cards, the journal. */
import type { Deck } from '../deck/deck.ts';
import { SAVED_DECKS_KEY } from '../deck/saved-decks.ts';
import { type DeckCard, progressKey } from './deck-card.ts';
import { DeckStore } from './deck-store.ts';
import { calibrationOf } from './progress/calibration.ts';
import { Journal, JOURNAL_KEYS } from './progress/journal.ts';
import { localDay, type Snapshot } from './progress/journal-entries.ts';
import {
    countLevels,
    goalFor,
    type Knowledge,
    knowledgeOfAll,
    type LevelCount,
} from './progress/knowledge.ts';
import { PROGRESS_KEY, ProgressStore } from './progress/progress-store.ts';
import { rewordedQuestions } from './progress/reworded.ts';

const KEYS: ReadonlySet<string> = new Set([
    SAVED_DECKS_KEY,
    PROGRESS_KEY,
    ...Object.values(JOURNAL_KEYS),
]);

export class StudyData {
    readonly decks = new DeckStore();
    readonly progress: ProgressStore;
    readonly journal = new Journal();

    /** @param onStorageFull - when progress can't be saved any more */
    constructor(onStorageFull: () => void) {
        this.progress = new ProgressStore(onStorageFull);
        this.load();
    }

    load(): void {
        this.decks.load();
        this.progress.load();
        this.journal.load();
    }

    /**
     * Saves a new or updated deck.
     * @returns false when there is no room for it
     */
    importDeck(name: string, deck: Deck): boolean {
        const before = this.decks.get(name);
        if (!this.decks.save(name, deck)) return false;
        const moves = before ? rewordedQuestions(before.cards, deck.cards) : [];
        if (moves.length > 0) {
            this.progress.move(
                moves.map(([from, to]) => [progressKey(name, from), progressKey(name, to)])
            );
        }
        return true;
    }

    levelsOf(cards: readonly DeckCard[]): LevelCount {
        return countLevels(this.progress.ofAll(cards));
    }

    knowledgeOf(cards: readonly DeckCard[]): Knowledge {
        return knowledgeOfAll(this.progress.ofAll(cards));
    }

    /** The Lernstand of whole decks. Decks that are gone do not count. */
    knowledgeOfDecks(names: readonly string[]): Knowledge {
        return this.knowledgeOf(this.decks.cardsOf(names));
    }

    goalOfDecks(names: readonly string[]): number {
        return goalFor(this.decks.cardsOf(names));
    }

    /** @returns null as long as nothing was practised */
    takeSnapshot(): Snapshot | null {
        const { names } = this.decks;
        const cards = this.decks.cardsOf(names);
        const { percent, attempted, total } = this.knowledgeOf(cards);
        if (attempted === 0) return null;
        const perDeck = names
            .map((name) => [name, this.knowledgeOfDecks([name])] as const)
            .filter(([, knowledge]) => knowledge.attempted > 0);
        return {
            date: localDay(new Date()),
            overallPercent: percent,
            attempted,
            total,
            masteredCount: this.levelsOf(cards).levels[3],
            calibration: calibrationOf(this.progress.entries.map(([, progress]) => progress))
                .percent,
            perDeck: Object.fromEntries(
                perDeck.map(([name, knowledge]) => [name, knowledge.percent])
            ),
        };
    }

    /**
     * Takes over what another tab has saved. A library link opens a new tab
     * every time, so the app is often open twice; each tab saves decks and
     * progress as a whole, and an answer in the older one would put back
     * everything the newer one had saved.
     * @param onChange - with the new data in place
     */
    followOtherTabs(onChange: (haveDecksChanged: boolean) => void): void {
        const takeOver = (): void => {
            // No room to save: what is in memory is newer than what is stored.
            if (this.progress.isUnsaved) return;
            const before = JSON.stringify(this.decks.all);
            this.load();
            onChange(JSON.stringify(this.decks.all) !== before);
        };
        addEventListener('storage', ({ key }) => {
            // Null: the whole storage was cleared.
            if (key === null || KEYS.has(key)) takeOver();
        });
        // A phone freezes tabs in the background: the event may never come.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') takeOver();
        });
        addEventListener('pageshow', ({ persisted }) => {
            if (persisted) takeOver();
        });
    }
}
