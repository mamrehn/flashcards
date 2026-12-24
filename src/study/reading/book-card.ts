/** One card in the reading view, question and answer together. */
import {
    canonicalLabel,
    type Card,
    cardCode,
    type ChoiceCard,
    isChoiceCard,
    isIdentifyCard,
    isMatchingCard,
    type MatchingCard,
} from '../../deck/card.ts';
import { codeText, showCode } from '../../shared/code-view.ts';
import { make } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { plainExplanation } from '../cards/plain-explanation.ts';
import { describeHistory, type ReadCard } from './reading-order.ts';

function optionList({
    options,
    correct,
    explanations = {},
    codeLanguage,
}: ChoiceCard): HTMLElement {
    const rows = options.flatMap((option, index) => {
        const isRight = correct.includes(index);
        const row = make(
            'div',
            `book-option ${isRight ? 'book-option-correct' : 'book-option-wrong'}`,
            icon(isRight ? 'check' : 'cross', 18, 3),
            ' ',
            make(
                'span',
                '',
                ...(isRight ? [make('span', 'sr-only', 'Richtig: ')] : []),
                codeText(option, codeLanguage)
            )
        );
        const reason = explanations[index];
        if (!reason) return [row];
        const text = codeText(plainExplanation(reason), codeLanguage);
        return [row, make('div', 'book-option-explanation', text)];
    });
    return make('div', 'book-card-options', ...rows);
}

function pairList({ pairs }: MatchingCard): HTMLElement {
    const rows = pairs.map(({ left, right }) => {
        // A distractor belongs to nothing: say so instead of a gap.
        const term = left ?? make('em', 'book-pair-none', 'passt zu nichts');
        const dash = make('span', '', '–');
        dash.setAttribute('aria-hidden', 'true');
        return make(
            'div',
            'book-pair-row',
            make('span', 'book-pair-left', term),
            dash,
            make('span', 'book-pair-right', right)
        );
    });
    return make('div', 'book-card-pairs', ...rows);
}

function photo(source: string): HTMLImageElement {
    const image = make('img', 'book-card-photo');
    image.alt = '';
    image.loading = 'lazy';
    image.src = source;
    return image;
}

function answerOf(card: Card): HTMLElement[] {
    if (isIdentifyCard(card)) {
        // The name usually is the question already.
        const name = canonicalLabel(card);
        return [
            ...(card.media === null ? [] : [photo(card.media)]),
            ...(name === card.question ? [] : [make('div', 'book-card-answer', name)]),
        ];
    }
    if (isMatchingCard(card)) return [pairList(card)];
    if (isChoiceCard(card)) return [optionList(card)];
    return [make('div', 'book-card-answer', card.answer)];
}

function codeOf(card: Card): HTMLElement[] {
    const code = cardCode(card);
    if (!code) return [];
    const element = make('pre', 'card-code');
    showCode(element, code, card.codeLanguage ?? '');
    return [element];
}

export interface BookCardOptions {
    /** "Karte 3 von 12". */
    readonly place: string;
    /** The topic it comes from, when the reader can't know. */
    readonly source: string;
}

export function bookCard(
    { deckCard: { card }, history }: ReadCard,
    { place, source }: BookCardOptions
): HTMLElement {
    const { question, categories = [], explanation = '' } = card;
    const heading = [place, ...(categories.length > 0 ? [categories.join(', ')] : [])].join(' · ');
    const lines: readonly (readonly [className: string, text: string])[] = [
        ['book-card-explanation', isChoiceCard(card) ? plainExplanation(explanation) : explanation],
        ['book-card-source', source && `Quelle: ${source}`],
    ];
    return make(
        'div',
        'book-card',
        make('div', 'book-card-number', heading),
        ...(history.length > 0
            ? [make('div', 'book-card-sr-badge', describeHistory(history))]
            : []),
        make('div', 'book-card-question', question),
        ...codeOf(card),
        ...answerOf(card),
        ...lines.filter(([, text]) => text).map(([className, text]) => make('div', className, text))
    );
}
