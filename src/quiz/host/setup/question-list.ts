/** All loaded questions with their answers, to look through and to take some out. */
import { type ChoiceCard, isMatchingCard, type MatchingCard } from '../../../deck/card.ts';
import { byId, make, makeButton, setHidden } from '../../../shared/dom.ts';
import { icon } from '../../../shared/icons.ts';
import { optionText } from '../../pieces.ts';
import type { QuizCard } from '../quiz-card.ts';

const elements = {
    /** Closed at first: a whole deck is many screens long. */
    details: byId('questions-list', HTMLElement),
    summary: byId('questions-list-summary', HTMLElement),
    items: byId('questions-container', HTMLElement),
};

function pairItems({ pairs }: MatchingCard): HTMLLIElement[] {
    return pairs.map(({ left, right }) =>
        make('li', '', left === null ? `${right} (passt zu keinem Begriff)` : `${left} → ${right}`)
    );
}

function optionItems({ options, correct, codeLanguage = '' }: ChoiceCard): HTMLLIElement[] {
    return options.map((option, index) => {
        const item = make('li', '', ...optionText(option, codeLanguage).childNodes);
        if (!correct.includes(index)) return item;
        item.className = 'is-correct';
        item.append(make('span', 'sr-only', ' (richtig)'), icon('check', 18, 3));
        return item;
    });
}

function questionItem(card: QuizCard, index: number, onRemove: () => void): HTMLElement {
    const remove = makeButton('remove-question', [icon('trash', 20)], onRemove);
    remove.setAttribute('aria-label', `Frage ${index + 1} entfernen`);
    remove.title = 'Frage entfernen';
    const answers = isMatchingCard(card) ? pairItems(card) : optionItems(card);
    return make(
        'div',
        'question-item',
        make(
            'div',
            'question-item-head',
            make('p', 'question-item-text', `${index + 1}. ${card.question}`),
            remove
        ),
        make('ol', 'question-item-options', ...answers)
    );
}

export function showQuestionList(
    cards: readonly QuizCard[],
    onRemove: (index: number) => void
): void {
    setHidden(elements.details, cards.length === 0);
    elements.summary.textContent = `${cards.length} ${cards.length === 1 ? 'Frage' : 'Fragen'} ansehen`;
    elements.items.replaceChildren(
        ...cards.map((card, index) => questionItem(card, index, () => onRemove(index)))
    );
}
