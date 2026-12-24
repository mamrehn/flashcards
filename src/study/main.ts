/** The study app: choose decks, practise them in rounds, see how they sit. */
import { byId, onClick } from '../shared/dom.ts';
import { drawStaticIcons } from '../shared/icons.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';
import type { DeckCard } from './deck-card.ts';
import { setUpFileControls } from './files/file-controls.ts';
import { FileImport } from './files/file-import.ts';
import { LibraryLink } from './files/library-link.ts';
import { Hub, type HubTab } from './hub/hub.ts';
import { ManageView } from './hub/manage/manage-view.ts';
import { Overview } from './hub/overview/overview.ts';
import { dismissMessages, showError } from './messages.ts';
import { asksConfidence } from './picker/confidence-option.ts';
import { DeckPicker } from './picker/deck-picker.ts';
import { BookView } from './reading/book-view.ts';
import { listenForKeys } from './round/keyboard.ts';
import type { RoundSource } from './round/round.ts';
import { StudySession } from './round/study-session.ts';
import { Screens } from './screens.ts';
import { StudyData } from './study-data.ts';
import { announceUpdates } from './update-banner.ts';

function warnOfFullStorage(): void {
    showError('Dein Lernstand lässt sich gerade nicht speichern: Der Speicher ist voll.');
}

class StudyApp {
    readonly #data = new StudyData(warnOfFullStorage);
    readonly #screens = new Screens(() => {
        this.#openPicker();
    });
    readonly #session = new StudySession({ data: this.#data, asksConfidence });
    readonly #book = new BookView(this.#data);
    readonly #picker = new DeckPicker(this.#data, {
        onStart: (source) => {
            this.#practise(source);
        },
        onRead: ({ decks, cards }) => {
            this.#read(cards, `Lesemodus — ${this.#data.decks.titleOfAll(decks)}`);
        },
        onOpenProgress: () => {
            this.#openHub('overview');
        },
    });
    readonly #hub = new Hub({
        overview: new Overview({
            data: this.#data,
            asksConfidence,
            onPractise: (source) => {
                this.#practise(source);
            },
        }),
        manage: new ManageView(this.#data, {
            onPractise: (source) => {
                this.#practise(source);
            },
            onRead: (cards, title) => {
                this.#read(cards, title);
            },
        }),
    });

    start(): void {
        this.#setUpImports();
        this.#setUpResults();
        listenForKeys(this.#session, () => this.#screens.current === 'round');
        this.#data.followOtherTabs((haveDecksChanged) => {
            // The running round goes on.
            if (haveDecksChanged && this.#screens.current === 'picker') this.#picker.reload();
        });
        this.#picker.show();
    }

    #setUpImports(): void {
        const showImported = (names: readonly string[]): void => {
            this.#picker.showImported(names);
        };
        const files = new FileImport(this.#data, {
            onImported: showImported,
            onStart: (source) => {
                this.#practise(source);
            },
            onRestored: () => {
                this.#picker.show('');
            },
        });
        setUpFileControls(this.#data, (chosen) => files.importAll(chosen));
        const link = new LibraryLink(this.#data, {
            onImported: showImported,
            onPreview: (cards, title, importUrl) => {
                this.#read(cards, title, importUrl);
            },
        });
        // By then the library that opens the archives is there.
        document.addEventListener('DOMContentLoaded', () => void link.follow());
    }

    /** The ways on from the results of a round. */
    #setUpResults(): void {
        const leaveTo = (id: string, open: () => void): void => {
            onClick(byId(id, HTMLButtonElement), () => {
                this.#session.stop();
                open();
            });
        };
        leaveTo('upload-new-btn', () => {
            this.#openPicker();
        });
        leaveTo('feedback-progress-btn', () => {
            this.#openHub('overview');
        });
        leaveTo('return-to-sr-btn', () => {
            this.#openHub('manage');
        });
    }

    #openPicker(): void {
        this.#screens.show('picker', { title: 'Lernkarten' });
        this.#picker.show();
    }

    #openHub(tab: HubTab): void {
        this.#screens.show('hub', { title: 'Fortschritt' });
        this.#hub.open(tab);
    }

    #practise(source: RoundSource): void {
        dismissMessages();
        this.#screens.show('round', this.#headingOf(source));
        this.#session.start(source);
    }

    #headingOf({ kind, decks: names }: RoundSource): { title: string; words: string } {
        if (kind === 'levels') return { title: 'Wiederholung', words: 'Wiederholung' };
        const { decks } = this.#data;
        const title = decks.titleOfAll(names);
        const [first] = names;
        const isOneTopic = first !== undefined && title === decks.titleOf(first);
        return { title, words: isOneTopic ? decks.wordsOf(first) : title };
    }

    #read(cards: readonly DeckCard[], title: string, importUrl?: string): void {
        this.#book.show(cards, title, importUrl);
        this.#screens.show('book');
    }
}

drawStaticIcons();
announceUpdates();
new StudyApp().start();
registerServiceWorker();
