/** The page of a single deck. */
import type { LibraryCategory, LibraryDeck, ManifestType } from '../deck/library-manifest.ts';
import { make } from '../shared/dom.ts';
import { icon, typeIcon, type TypeIconName } from '../shared/icons.ts';
import { deckSign, studyUrl } from './deck-card.ts';
import type { ImportStatus } from './import-status.ts';
import { longDescription } from './long-description.ts';

interface CardTypeInfo {
    readonly key: ManifestType;
    readonly icon: TypeIconName;
    readonly name: string;
}

/** The card types in their fixed order. */
const CARD_TYPES: readonly CardTypeInfo[] = [
    { key: 'multipleChoice', icon: 'mc', name: 'Multiple Choice' },
    { key: 'text', icon: 'text', name: 'Freitext' },
    { key: 'matching', icon: 'match', name: 'Zuordnen' },
    { key: 'identify', icon: 'other', name: 'Bilder' },
];

const START_WORDS: Readonly<Record<ImportStatus, string>> = {
    missing: 'Jetzt lernen',
    current: 'Weiterlernen',
    outdated: 'Neue Fassung holen',
};

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}

function statusNote(status: ImportStatus): HTMLElement[] {
    if (status === 'missing') return [];
    const isCurrent = status === 'current';
    return [
        make(
            'p',
            'detail-status',
            icon(isCurrent ? 'check' : 'loop', 18, 3),
            isCurrent
                ? 'Du hast dieses Deck schon geladen.'
                : 'Dieses Deck hat sich geändert. Dein Lernstand bleibt, nur umformulierte Fragen starten neu.'
        ),
    ];
}

function introduction(deck: LibraryDeck, status: ImportStatus): HTMLElement {
    const start = make('a', 'push', START_WORDS[status]);
    start.href = studyUrl(deck);
    const preview = make('a', 'push-quiet', 'Karten ansehen');
    preview.href = `cards.html?preview=${encodeURIComponent(deck.id)}`;
    preview.title = 'Alle Karten dieses Decks nacheinander lesen, ohne zu speichern';

    const intro = make('div', 'detail-intro', make('h1', 'detail-title', deck.title));
    if (deck.meta?.description) {
        intro.append(make('p', 'detail-description', deck.meta.description));
    }
    intro.append(make('div', 'detail-actions', start, preview), ...statusNote(status));
    return make('div', 'detail-head', deckSign(deck, 120), intro);
}

/** The card types of a deck with their counts; also the key to the bars below. */
function typeLegend(types: LibraryDeck['types']): HTMLUListElement {
    const list = make('ul', 'type-legend');
    for (const { key, icon: sign, name } of CARD_TYPES.filter((type) => types[type.key] > 0)) {
        const mark = make('span', 'type-mark', typeIcon(sign, 17));
        mark.dataset['type'] = sign;
        list.append(make('li', '', mark, make('strong', '', String(types[key])), ` ${name}`));
    }
    return list;
}

/** @param longest - the count that fills the whole width */
function topicBar({ types }: LibraryCategory, longest: number): HTMLSpanElement {
    const bar = make('span', 'topic-bar');
    const words: string[] = [];
    for (const { key, icon: sign, name } of CARD_TYPES) {
        const count = types[key];
        if (!count) continue;
        const part = make('i', '', String(count));
        part.dataset['type'] = sign;
        part.style.width = `${(count / longest) * 100}%`;
        part.title = `${count} ${name}`;
        bar.append(part);
        words.push(part.title);
    }
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', words.join(', '));
    return bar;
}

/** The topics, each as a bar split by card type. All share one scale to compare them. */
function topicBars(categories: readonly LibraryCategory[]): HTMLUListElement {
    const longest = Math.max(...categories.map(({ count }) => count));
    const rows = categories.map((category) =>
        make(
            'li',
            '',
            make('span', 'topic-name', category.name),
            topicBar(category, longest),
            make('strong', 'topic-total', String(category.count))
        )
    );
    return make('ul', 'topic-bars', ...rows);
}

function topics({ questionCount, categories, types }: LibraryDeck): HTMLElement {
    const cards = questionCount === 1 ? '1 Karte' : `${questionCount} Karten`;
    const heading = categories.length > 1 ? `${cards} in ${categories.length} Themen` : cards;
    const head = make('div', 'detail-section-head', make('h2', '', heading), typeLegend(types));
    const section = make('section', 'detail-section', head);
    if (categories.length > 0) section.append(topicBars(categories));
    return section;
}

function fileLink(filename: string): HTMLAnchorElement {
    const link = make('a', '', filename);
    link.href = `https://github.com/mamrehn/flashcards/blob/main/decks/${encodeURIComponent(filename)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
}

/** Everything about the deck, down to its file: that one may be named differently. */
function facts({ meta, filename, version, size }: LibraryDeck): HTMLElement {
    const rows: readonly (readonly [label: string, value: string | Node | undefined])[] = [
        ['Schulart', meta?.institution],
        ['Bildungsgang', meta?.program],
        ['Fach', meta?.subject],
        ['Klasse', meta?.gradeLevel],
        ['Lerneinheit', meta?.learningUnit],
        ['Autor:in', meta?.author],
        ['Datei', fileLink(filename)],
        ['Version', version],
        ['Größe', formatBytes(size)],
    ];
    const list = make('dl', 'detail-meta');
    for (const [label, value] of rows) {
        if (value) list.append(make('div', '', make('dt', '', label), make('dd', '', value)));
    }
    return make('section', 'detail-section', make('h2', '', 'Über das Deck'), list);
}

export function deckDetail(deck: LibraryDeck, status: ImportStatus): Node[] {
    const description = longDescription(deck.longDescription);
    return [
        introduction(deck, status),
        topics(deck),
        ...(description ? [description] : []),
        facts(deck),
    ];
}

export function unknownDeck(): HTMLElement {
    return make(
        'div',
        'state-message',
        'Dieses Deck wurde nicht in der Bibliothek gefunden. Vielleicht wurde es entfernt.'
    );
}
