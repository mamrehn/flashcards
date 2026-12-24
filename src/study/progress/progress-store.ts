/** The progress of all cards, as saved on this device. */
import { isPlainObject, parseJson } from '../../shared/json.ts';
import { readStorage, writeStorage } from '../../shared/storage.ts';
import { type DeckCard, keyOf, parseKey } from '../deck-card.ts';
import {
    afterAnswer,
    type CardProgress,
    type GradedAnswer,
    levelOf,
    parseCardProgress,
} from './card-progress.ts';
import type { ProgressList } from './knowledge.ts';

export const PROGRESS_KEY = 'spacedRepetitionData';

export type ProgressMap = ReadonlyMap<string, CardProgress>;

/** From storage or a backup. */
export function parseProgressMap(value: unknown): Map<string, CardProgress> {
    const entries = Object.entries(isPlainObject(value) ? value : {})
        .filter(([key]) => parseKey(key) !== undefined)
        .map(([key, raw]) => [key, parseCardProgress(raw)] as const)
        .filter((entry): entry is [string, CardProgress] => entry[1] !== null);
    return new Map(entries);
}

export class ProgressStore {
    readonly #onStorageFull: () => void;
    #progress = new Map<string, CardProgress>();
    #isUnsaved = false;

    /** @param onStorageFull - called once, until saving works again */
    constructor(onStorageFull: () => void) {
        this.#onStorageFull = onStorageFull;
    }

    /** The storage refused the last write: only this page knows the progress. */
    get isUnsaved(): boolean {
        return this.#isUnsaved;
    }

    get size(): number {
        return this.#progress.size;
    }

    get entries(): readonly (readonly [string, CardProgress])[] {
        return [...this.#progress];
    }

    load(): void {
        this.#progress = parseProgressMap(parseJson(readStorage(PROGRESS_KEY) ?? '{}'));
    }

    get(key: string): CardProgress | undefined {
        return this.#progress.get(key);
    }

    of(card: DeckCard): CardProgress | undefined {
        return this.get(keyOf(card));
    }

    ofAll(cards: readonly DeckCard[]): ProgressList {
        return cards.map((card) => this.of(card));
    }

    isSitting(card: DeckCard): boolean {
        return levelOf(this.of(card)) === 3;
    }

    answer(card: DeckCard, answer: GradedAnswer): void {
        this.set(keyOf(card), afterAnswer(this.of(card), answer, new Date()));
    }

    /** @param progress - what was known before; undefined for a card that was new */
    restore(card: DeckCard, progress: CardProgress | undefined): void {
        if (progress) this.set(keyOf(card), progress);
        else this.remove([keyOf(card)]);
    }

    set(key: string, progress: CardProgress): void {
        this.#progress.set(key, progress);
        this.#save();
    }

    remove(keys: readonly string[]): void {
        for (const key of keys) this.#progress.delete(key);
        this.#save();
    }

    /** Files progress under another key, unless there is some already. */
    move(moves: readonly (readonly [from: string, to: string])[]): void {
        for (const [from, to] of moves) {
            const progress = this.get(from);
            if (!progress || this.#progress.has(to)) continue;
            this.#progress.set(to, progress);
            this.#progress.delete(from);
        }
        this.#save();
    }

    /** @returns false when there is no room: then everything stays as it was */
    replaceAll(progress: ProgressMap): boolean {
        if (!writeStorage(PROGRESS_KEY, JSON.stringify(Object.fromEntries(progress)))) return false;
        this.#progress = new Map(progress);
        return true;
    }

    toJson(): Record<string, CardProgress> {
        return Object.fromEntries(this.#progress);
    }

    #save(): void {
        const isSaved = writeStorage(PROGRESS_KEY, JSON.stringify(this.toJson()));
        const isNews = !isSaved && !this.#isUnsaved;
        this.#isUnsaved = !isSaved;
        if (isNews) this.#onStorageFull();
    }
}
