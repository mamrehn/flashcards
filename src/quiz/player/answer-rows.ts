/** The solution beside the own answer: what was found, what was missed, what does not fit. */
import type { QuestionMessage } from '../../../server/src/protocol.ts';
import { make } from '../../shared/dom.ts';
import { levelMark } from '../../shared/icons.ts';
import { letterBadge, optionText } from '../pieces.ts';
import { compareAnswer } from '../scoring.ts';

/** `plain`: nothing was found, so the list simply says what is right. */
type RowState = 'found' | 'missed' | 'extra' | 'plain';

const WORDS: Readonly<Record<Exclude<RowState, 'plain'>, string>> = {
    found: 'deine Wahl',
    missed: 'auch richtig',
    extra: 'deine Wahl',
};

/** The words "deine Wahl" stand beside both, so the sign carries the difference. */
function signOf(state: RowState): HTMLElement | null {
    if (state !== 'found' && state !== 'extra') return null;
    const sign = state === 'found' ? levelMark(3, 24, 'check') : levelMark(0, 24, 'lens');
    sign.setAttribute('role', 'img');
    sign.setAttribute('aria-label', state === 'found' ? 'Richtig' : 'Nicht richtig');
    return sign;
}

function answerRow(text: string, state: RowState, codeLanguage: string): HTMLLIElement {
    const row = make('li', 'answer-row', optionText(text, codeLanguage));
    row.dataset['state'] = state;
    if (state !== 'plain') {
        const note = make('small', '', WORDS[state]);
        const sign = signOf(state);
        if (sign) note.append(sign);
        row.append(note);
    }
    return row;
}

/** The right pairs. */
function pairRows(
    { options, codeLanguage = '' }: QuestionMessage,
    { right, chosen, found }: ReturnType<typeof compareAnswer>
): HTMLLIElement[] {
    return Array.from(right, (key) => {
        const [term = 0, assignment = 0] = String(key).split(':').map(Number);
        const text = `${options[term] ?? ''} → ${options[assignment] ?? ''}`;
        const state = chosen.has(key) ? 'found' : 'missed';
        return answerRow(text, found === 0 ? 'plain' : state, codeLanguage);
    });
}

/** The right options and the chosen ones, with the same letters as on the board. */
function optionRows(
    { options, codeLanguage = '' }: QuestionMessage,
    { right, chosen, found }: ReturnType<typeof compareAnswer>
): HTMLLIElement[] {
    const stateOf = (index: number): RowState | null => {
        if (right.has(index)) {
            if (found === 0) return 'plain';
            return chosen.has(index) ? 'found' : 'missed';
        }
        return found > 0 && chosen.has(index) ? 'extra' : null;
    };
    return options.flatMap((option, index) => {
        const state = stateOf(index);
        if (state === null) return [];
        const row = answerRow(option, state, codeLanguage);
        row.prepend(letterBadge(index));
        return [row];
    });
}

export function answerRows(
    question: QuestionMessage,
    correct: readonly number[],
    answer: readonly number[]
): HTMLUListElement {
    const { matching = null } = question;
    const comparison = compareAnswer({ correct, matching }, answer);
    const rows = matching ? pairRows(question, comparison) : optionRows(question, comparison);
    return make('ul', 'answer-rows', ...rows);
}
