/** The field for an answer, and on the back of the card what the student wrote or chose. */
import { byId, setHidden } from '../../shared/dom.ts';

const elements = {
    field: byId('user-answer-input', HTMLInputElement),
    own: byId('user-answer-container', HTMLElement),
    ownLabel: byId('user-answer-label', HTMLElement),
    ownText: byId('user-answer-display', HTMLElement),
};

export const answerField = elements.field;

export function openAnswerField(): void {
    elements.field.value = '';
    setHidden(elements.field, false);
}

export function writtenAnswer(): string {
    return elements.field.value.trim();
}

/** @param text - when it is empty, nothing is shown */
export function showOwnAnswer(text: string, label = 'Du hast geschrieben'): void {
    elements.ownLabel.textContent = label;
    elements.ownText.textContent = text;
    setHidden(elements.own, text === '');
}
