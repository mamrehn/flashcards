/**
 * Questions for a host without an idea of their own.
 *
 * @pure
 */
import { shuffled } from '../../shared/random.ts';

/** "Wer …?": all of them ask for people in the room. */
export const SUGGESTIONS: readonly string[] = [
    'Mebis-Sherpa: Wer hat die eigene Gruppe durch die tiefsten Mebis-Kapitel gecarried und alle mit Lösungen versorgt?',
    'Koffein-Reaktor: Wer besteht nach drei Jahren eigentlich zu 80 % aus Energydrinks und Mate statt aus Wasser?',
    'Linux-Prediger*in: Wer lässt keine Gelegenheit aus zu betonen, dass Windows Müll ist und Arch das einzig Wahre ist? (I use Arch, btw)',
    'Git-Poet*in: Wer schreibt die wildesten Commit-Messages? (z. B. "update", "fix", "asdasd", "jetzt gehts")',
    'Stealth-Gamer*in: Wer hat im Unterricht völlig unbemerkt hunderte Stunden in Games versenkt?',
    'Zukünftige*r Start-up-Milliardär*in: Wer gründet als Erstes ein Start-up für ein überkomplexes Gadget, das absolut niemand braucht?',
    'Chief Hydration Officer (CHO): Wer hat heldenhaft die Klasse am Wasserspender versorgt und vor dem Dehydrieren bewahrt?',
    'ChatGPT-Magier*in: Wer hat die gesamte schulische Existenz aus perfekten Prompts zusammengeklebt – und es hat funktioniert?',
    'Bullshit-Bingo-Legende: Schlecht gelernt, perfekt verkauft: Wer referiert souverän über Themen, die erst 5 Minuten vorher gegoogelt wurden?',
    'Heimliche*r 1st-Level-Support: Wer ist die unfreiwillige Dauer-Hotline für die ByCS- und WLAN-Probleme der kompletten Klasse?',
    'Berichtsheft-Pedant*in: Wer führt das Berichtsheft wie ein Git-Repo – mit fix:-Einträgen und einem Branch pro Quartal?',
    'IHK-Stoiker*in: Wer hat in der Abschlussprüfung eiskalt vier Sekunden vor Abgabe das letzte Kreuz gesetzt?',
    'Hardware-Jünger*in: Wer investiert das allererste richtige Gehalt sofort in eine RTX 5090?',
    'Meme-Beauftragte*r: Wer postet im Klassenchat deutlich mehr Memes und :wq-Jokes als ernsthafte Nachrichten?',
    'Open-Source-Philanthrop*in: Wer hat während des Unterrichts heimlich Bug-Bounties gesammelt oder Pull Requests eingereicht?',
];

/**
 * Goes through the questions in an order that is shuffled once. What the host
 * types narrows them down; when nothing contains it, all of them count again.
 */
export class Suggestions {
    readonly #questions = shuffled(SUGGESTIONS);
    #position = 0;

    get current(): string {
        return this.#questions[this.#position] ?? '';
    }

    /** Stays with the current question as long as it fits what is typed. */
    follow(typed: string): void {
        if (!this.#fits(typed)(this.current)) this.next(typed);
    }

    /** The next question that fits; the same one when it is the only one. */
    next(typed: string): void {
        const count = this.#questions.length;
        const fits = this.#fits(typed);
        for (let step = 1; step < count; step++) {
            const position = (this.#position + step) % count;
            if (!fits(this.#questions[position] ?? '')) continue;
            this.#position = position;
            return;
        }
    }

    #fits(typed: string): (question: string) => boolean {
        const needle = typed.trim().toLowerCase();
        const contains = (question: string): boolean => question.toLowerCase().includes(needle);
        return this.#questions.some((question) => contains(question)) ? contains : () => true;
    }
}
