/** Collects the questions out of the files that a teacher has chosen. */
import { isMatchingCard } from '../../../deck/card.ts';
import {
    isDeckFile,
    type JsonFile,
    MANIFEST_FILE,
    readDeckFile,
} from '../../../deck/deck-files.ts';
import { type QuizCard, readQuizCards } from '../quiz-card.ts';

export interface QuestionImport {
    readonly cards: readonly QuizCard[];
    /** How many files were read. */
    readonly files: number;
    /** Cards that can't be played live. */
    readonly skipped: number;
    readonly failed: number;
}

const isCardFile = ({ name }: JsonFile): boolean => name.toLowerCase() !== MANIFEST_FILE;

/** @returns null for a file that can't be read */
async function tryToRead(file: File): Promise<JsonFile[] | null> {
    if (!isDeckFile(file)) return null;
    try {
        return await readDeckFile(file);
    } catch (error) {
        console.error('Could not read a file:', error);
        return null;
    }
}

export async function importQuestions(files: readonly File[]): Promise<QuestionImport> {
    const read = await Promise.all(files.map((file) => tryToRead(file)));
    const contents = read
        .flatMap((file) => file ?? [])
        .filter((file) => isCardFile(file))
        .map(({ content }) => content);
    const usable = contents.filter((content) => content !== undefined);
    const results = usable.map((content) => readQuizCards(content));
    return {
        cards: results.flatMap(({ cards }) => cards),
        files: usable.length,
        skipped: results.reduce((sum, { skipped }) => sum + skipped, 0),
        failed: read.filter((file) => file === null).length + contents.length - usable.length,
    };
}

/** "12 Multiple-Choice-Fragen", or "15 Fragen (12 Multiple Choice, 3 Zuordnung)". */
function describeMix(cards: readonly QuizCard[]): string {
    const matching = cards.filter((card) => isMatchingCard(card)).length;
    const choice = cards.length - matching;
    if (matching === 0) {
        return choice === 1 ? '1 Multiple-Choice-Frage' : `${choice} Multiple-Choice-Fragen`;
    }
    if (choice === 0) {
        return matching === 1 ? '1 Zuordnungsfrage' : `${matching} Zuordnungsfragen`;
    }
    return `${cards.length} Fragen (${choice} Multiple Choice, ${matching} Zuordnung)`;
}

export function describeImport({ cards, files, skipped, failed }: QuestionImport): string {
    if (cards.length === 0) {
        return 'Keine spielbaren Fragen gefunden. Live gespielt werden Multiple-Choice- und Zuordnungsfragen.';
    }
    return [
        `Importiert: ${describeMix(cards)} aus ${files} Datei(en).`,
        ...(skipped > 0 ? [`${skipped} Freitext-Karte(n) übersprungen.`] : []),
        ...(failed > 0 ? [`${failed} Datei(en) fehlgeschlagen.`] : []),
    ].join(' ');
}
