/** A deck in the grid, and what the detail page shares with it. */
import type { LibraryDeck } from '../deck/library-manifest.ts';
import { isPlainClick, make } from '../shared/dom.ts';
import { deckIcon, icon } from '../shared/icons.ts';
import type { ImportStatus } from './import-status.ts';

/** The large sign of a deck, chosen by everything that says what it is about. */
export function deckSign({ title, filename, meta }: LibraryDeck, size: number): SVGSVGElement {
    return deckIcon(`${title} ${filename} ${meta?.learningUnit ?? ''}`, size);
}

/** Starts learning: the study app imports the deck, or its new version, first. */
export function studyUrl({ id }: LibraryDeck): string {
    return `cards.html?import=${encodeURIComponent(id)}`;
}

/** Where a deck belongs, in one line: "ITT, Klasse 11". */
function deckPlace({ meta }: LibraryDeck): string {
    const grade = meta?.gradeLevel ? `Klasse ${meta.gradeLevel}` : '';
    return [meta?.subject, grade].filter(Boolean).join(', ');
}

function statusPill(status: ImportStatus): HTMLElement[] {
    if (status === 'missing') return [];
    const isCurrent = status === 'current';
    return [
        make(
            'span',
            `status-pill ${isCurrent ? 'imported' : 'update'}`,
            icon(isCurrent ? 'check' : 'loop', 16, 3),
            isCurrent ? 'geladen' : 'neue Fassung'
        ),
    ];
}

/** The whole card opens the deck's page; its button starts learning right away. */
export function deckCard(
    deck: LibraryDeck,
    status: ImportStatus,
    onOpen: (url: string) => void
): HTMLElement {
    const link = make('a', 'deck-card-link', deck.title);
    link.href = `library.html?deck=${encodeURIComponent(deck.id)}`;
    link.addEventListener('click', (event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        onOpen(link.href);
    });
    const place = deckPlace(deck);
    const names = make('div', '', make('h2', 'deck-card-title', link));
    if (place) names.append(make('p', 'deck-card-place', place));

    const go = make(
        'a',
        'deck-card-go push-quiet',
        status === 'missing' ? 'Lernen' : 'Weiterlernen'
    );
    go.href = studyUrl(deck);
    go.setAttribute('aria-label', `${go.text}: ${deck.title}`);
    const count = make('strong', '', String(deck.questionCount));

    const card = make(
        'article',
        'deck-card',
        make('div', 'deck-card-head', deckSign(deck, 48), names)
    );
    if (deck.meta?.description) {
        card.append(make('p', 'deck-card-description', deck.meta.description));
    }
    card.append(
        make(
            'div',
            'deck-card-foot',
            make('p', 'deck-card-count', count, ' Karten'),
            ...statusPill(status),
            go
        )
    );
    return card;
}
