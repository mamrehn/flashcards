/** The preparation: which questions are asked, and by which rules. */
import { byId, onClick, setHidden } from '../../../shared/dom.ts';
import { acceptDroppedFiles } from '../../../shared/drop-zone.ts';
import { shuffled } from '../../../shared/random.ts';
import { showMessage } from '../../../shared/toast.ts';
import { Game } from '../game.ts';
import { toLiveQuestion } from '../live-question.ts';
import type { QuizCard } from '../quiz-card.ts';
import { LibraryPicker } from './library-picker.ts';
import { QuestionForm } from './question-form.ts';
import { describeImport, importQuestions } from './question-import.ts';
import { showQuestionList } from './question-list.ts';
import { questionTimes } from './question-times.ts';
import { findRelayProblem } from './relay-limits.ts';
import { fillRules, readRules, type Rules } from './rules-form.ts';
import { TopicChips } from './topic-chips.ts';
import { TopicFilter } from './topic-filter.ts';

const elements = {
    dropZone: byId('quiz-drop-zone', HTMLElement),
    file: byId('json-file', HTMLInputElement),
    chooseFile: byId('own-file-btn', HTMLButtonElement),
    status: byId('file-status', HTMLElement),
    start: byId('start-quiz-btn', HTMLButtonElement),
    startHint: byId('setup-start-hint', HTMLElement),
};

interface SetupEvents {
    readonly onTopicsChange: () => void;
    /** Everything is ready to play. */
    readonly onGame: (game: Game) => void;
}

function makeGame(cards: readonly QuizCard[], { times, goal }: Rules): Game | null {
    const order = shuffled(cards);
    const seconds = questionTimes(order, times);
    const [first, ...others] = order.map((card, index) =>
        toLiveQuestion(card, seconds[index] ?? times.max)
    );
    return first ? new Game([first, ...others], goal) : null;
}

export class Setup {
    readonly #events: SetupEvents;
    readonly #filter = new TopicFilter();
    readonly #chips = new TopicChips(this.#filter, () => this.#showTopics());
    readonly #libraryPicker = new LibraryPicker({
        onLoading: () => (elements.status.textContent = 'Lädt …'),
        onLoaded: (file) => this.#import([file]),
        onFailed: () => {
            elements.status.textContent = '';
            showMessage('Das Deck konnte nicht geladen werden.', 'error');
        },
    });
    readonly #questionForm = new QuestionForm((card) => this.#setCards([...this.#cards, card]));
    #cards: readonly QuizCard[] = [];

    constructor(events: SetupEvents) {
        this.#events = events;
        onClick(elements.chooseFile, () => elements.file.click());
        elements.file.addEventListener('change', () => {
            const files = [...(elements.file.files ?? [])];
            // The same file can be chosen again, for example after a change.
            elements.file.value = '';
            if (files.length > 0) void this.#import(files);
        });
        acceptDroppedFiles(elements.dropZone, 'drag-over', (files) => this.#import(files));
        onClick(elements.start, () => this.#start());
    }

    get hasQuestions(): boolean {
        return this.#cards.length > 0;
    }

    /** What the players in the waiting room read: the topics that are played. */
    get topics(): readonly string[] {
        return this.#filter.names;
    }

    open(): void {
        fillRules();
        this.#questionForm.clear();
        this.#setCards(this.#cards);
        void this.#libraryPicker.open();
    }

    async #import(files: readonly File[]): Promise<void> {
        const result = await importQuestions(files);
        elements.status.textContent = describeImport(result);
        this.#setCards(result.cards);
    }

    #setCards(cards: readonly QuizCard[]): void {
        this.#cards = cards;
        this.#filter.update(cards);
        showQuestionList(cards, (removed) =>
            this.#setCards(cards.filter((_, index) => index !== removed))
        );
        setHidden(elements.start, !this.hasQuestions);
        setHidden(elements.startHint, this.hasQuestions);
        this.#showTopics();
    }

    #showTopics(): void {
        this.#chips.show(this.#filter.apply(this.#cards).length);
        this.#events.onTopicsChange();
    }

    /** Checks everything, so nothing goes wrong once the class is waiting. */
    #start(): void {
        const cards = this.#filter.apply(this.#cards);
        if (cards.length === 0) {
            showMessage('Bitte wähle mindestens ein Thema aus.', 'error');
            return;
        }
        const rules = readRules();
        if (!rules) return;
        const problem = findRelayProblem(cards);
        if (problem !== null) {
            showMessage(problem, 'error');
            return;
        }
        const game = makeGame(cards, rules);
        if (game) this.#events.onGame(game);
    }
}
