/** Brings files onto the device: decks, archives of decks, and backups. */
import { isDeckFile, isZipFile, type JsonFile, readDeckFile } from '../../deck/deck-files.ts';
import { uiConfirm } from '../../shared/dialog.ts';
import type { JsonObject } from '../../shared/json.ts';
import { showError, showMessage } from '../messages.ts';
import type { RoundSource } from '../round/round.ts';
import type { StudyData } from '../study-data.ts';
import { askableCards } from '../topics.ts';
import { isBackup, parseBackup, restoreBackup } from './backup.ts';
import { describeSkipped, findDecks, givenCards } from './found-decks.ts';

export const STORAGE_FULL = 'Speicher voll! Bitte lösche nicht benötigte Decks.';

export interface ImportEvents {
    /** Decks were added or replaced. */
    readonly onImported: (names: readonly string[]) => void;
    /** A single deck is practised right away. */
    readonly onStart: (source: RoundSource) => void;
    readonly onRestored: () => void;
}

export class FileImport {
    readonly #data: StudyData;
    readonly #events: ImportEvents;

    constructor(data: StudyData, events: ImportEvents) {
        this.#data = data;
        this.#events = events;
    }

    /** One after the other: each adds to what is saved. */
    async importAll(files: readonly File[]): Promise<void> {
        for (const file of files) await this.#import(file);
    }

    async #import(file: File): Promise<void> {
        if (!isDeckFile(file)) {
            showError('Bitte lade eine gültige JSON- oder ZIP-Datei hoch.');
            return;
        }
        const isZip = isZipFile(file);
        try {
            const contents = await readDeckFile(file);
            if (isZip) this.#importArchive(contents, file.name.replace(/\.zip$/i, ''));
            else await this.#importJson(contents);
        } catch (error) {
            console.error('Could not read the file:', error);
            showError(
                isZip ? 'Fehler beim Entpacken der ZIP-Datei.' : 'Fehler beim Lesen der JSON-Datei.'
            );
        }
    }

    #importArchive(files: readonly JsonFile[], name: string): void {
        const { decks, failed } = findDecks(files, { name });
        const saved = decks.filter((found) => this.#data.importDeck(found.name, found.deck));
        if (saved.length > 0) {
            this.#events.onImported(saved.map((found) => found.name));
            const failures = failed > 0 ? `, ${failed} fehlgeschlagen` : '';
            showMessage(
                `${saved.length} Decks erfolgreich importiert${failures}. ${describeSkipped(saved)}`.trim()
            );
        }
        if (saved.length < decks.length) {
            showError(STORAGE_FULL);
        } else if (saved.length === 0) {
            showError('Keine gültigen JSON-Dateien in der ZIP-Datei gefunden.');
        }
    }

    async #importJson(files: readonly JsonFile[]): Promise<void> {
        const content = files[0]?.content;
        if (content === undefined) throw new Error('The file is no JSON');
        if (isBackup(content)) {
            await this.#importBackup(content);
            return;
        }
        if (givenCards(content) === 0) {
            showError(
                'Ungültiges JSON-Format. Bitte stelle sicher, dass deine Datei ein "cards" Array mit mindestens einer Karte enthält.'
            );
            return;
        }
        const { decks } = findDecks(files, null);
        const [found] = decks;
        if (!found) {
            showError(
                'Keine gültigen Karten gefunden. Jede Karte muss entweder ein "question" und ein "answer" Feld ODER ein "question", "options" und "correct" Feld haben.'
            );
            return;
        }
        const { name, deck } = found;
        const isSaved = this.#data.importDeck(name, deck);
        this.#events.onImported([name]);
        this.#events.onStart({ kind: 'decks', decks: [name], cards: askableCards(name, deck) });
        // Starting the round clears the messages, so these come after it.
        const skipped = describeSkipped(decks);
        if (!isSaved) showError(STORAGE_FULL);
        else if (skipped) showMessage(skipped);
    }

    async #importBackup(file: JsonObject): Promise<void> {
        const backup = parseBackup(file);
        const { droppedDecks } = backup;
        const content = `${Object.keys(backup.decks).length} Decks`;
        const progress = `${backup.progress?.size ?? 0} SR-Einträge`;
        const paragraphs = [
            'Backup erkannt!',
            `${content} und ${progress} werden wiederhergestellt.`,
            ...(droppedDecks > 0 ? [`${droppedDecks} ungültige Decks werden übersprungen.`] : []),
            'Achtung: Vorhandene Daten werden überschrieben!',
        ];
        const isConfirmed = await uiConfirm(paragraphs.join('\n\n'), {
            confirmText: 'Wiederherstellen',
            danger: true,
        });
        if (!isConfirmed) return;
        if (!restoreBackup(this.#data, backup)) {
            showError('Speicher voll! Backup konnte nicht vollständig importiert werden.');
            return;
        }
        this.#events.onRestored();
        showMessage(`Backup importiert: ${content}, ${progress}.`);
    }
}
