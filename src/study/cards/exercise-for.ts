/** Every type of card has its own exercise. */
import { cardCode, isChoiceCard, isIdentifyCard, isMatchingCard } from '../../deck/card.ts';
import { showCode } from '../../shared/code-view.ts';
import { byId, setHidden } from '../../shared/dom.ts';
import type { DeckCard } from '../deck-card.ts';
import type { StudyData } from '../study-data.ts';
import { ChoiceExercise } from './choice/choice-exercise.ts';
import type { Exercise } from './exercise.ts';
import { resetExplanations } from './explanations.ts';
import { pickMode } from './identify/identify-modes.ts';
import { PickExercise } from './identify/pick-exercise.ts';
import { RecallExercise } from './identify/recall-exercise.ts';
import { MatchingExercise } from './matching/matching-exercise.ts';
import { TextExercise } from './text/text-exercise.ts';

const elements = {
    question: byId('question-text', HTMLElement),
    questionBack: byId('question-back', HTMLElement),
    code: byId('question-code', HTMLElement),
    codeBack: byId('question-back-code', HTMLElement),
};

/** An exercise shows the ones it needs. */
const EXERCISE_PARTS = [
    'user-answer-input',
    'options-container',
    'matching-container',
    'identify-media',
    'identify-choices',
    'user-answer-container',
    'options-container-back',
    'standard-answer-container',
    'matching-result-container',
    'identify-result-container',
].map((id) => byId(id, HTMLElement));

function makeExercise({ card, deck }: DeckCard, { decks, progress }: StudyData): Exercise {
    if (isMatchingCard(card)) return new MatchingExercise(card);
    if (isChoiceCard(card)) return new ChoiceExercise(card);
    if (!isIdentifyCard(card)) return new TextExercise(card);
    const siblings = decks.siblingsOf({ card, deck });
    const mode = pickMode(
        card,
        siblings,
        progress.of({ card, deck }) ?? { step: 0, repetitions: 0 }
    );
    return mode === 'pickLabel' || mode === 'pickMedia'
        ? new PickExercise(card, siblings, mode)
        : new RecallExercise(card, mode);
}

/** Puts a card on the table. */
export function openExercise(deckCard: DeckCard, data: StudyData): Exercise {
    for (const part of EXERCISE_PARTS) setHidden(part, true);
    resetExplanations();
    const exercise = makeExercise(deckCard, data);
    const { card } = deckCard;
    const question = exercise.question ?? card.question;
    elements.question.textContent = question;
    elements.questionBack.textContent = question;
    showCode(elements.code, cardCode(card), card.codeLanguage ?? '');
    showCode(elements.codeBack, cardCode(card), card.codeLanguage ?? '');
    return exercise;
}
