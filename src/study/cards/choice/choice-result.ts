/** The options again, now with what is right and what the student chose. */
import type { ChoiceCard } from '../../../deck/card.ts';
import type { Comparison } from '../../../deck/grading.ts';
import { textWithoutMarks } from '../../../shared/code-text.ts';
import { codeText } from '../../../shared/code-view.ts';
import { byId, make, setHidden } from '../../../shared/dom.ts';
import { icon, levelMark, rightMark, wrongMark } from '../../../shared/icons.ts';
import { explainOption, offerOptionExplanations } from '../explanations.ts';
import { plainExplanation } from '../plain-explanation.ts';

const container = byId('options-container-back', HTMLElement);

interface Look {
    readonly className: string;
    /** Names a fact and leaves the judging out. */
    readonly status: string;
    readonly mark: HTMLElement;
}

/** A frame around the tick: right, but not chosen. */
export function missedMark(): HTMLSpanElement {
    return make('span', 'missed-mark', icon('check', 14, 3.6));
}

function lookOf(index: number, { right, chosen, found }: Comparison): Look {
    const isRight = right.has(index);
    if (chosen.has(index)) {
        const className = isRight ? 'mc-correct-selected' : 'mc-incorrect-selected';
        return { className, status: 'deine Wahl', mark: isRight ? rightMark(24) : wrongMark(24) };
    }
    if (!isRight) return { className: 'mc-neutral', status: '', mark: make('span') };
    return right.size > 1
        ? {
              className: 'mc-missed',
              status: found > 0 ? 'auch richtig' : 'richtig',
              mark: missedMark(),
          }
        : { className: 'mc-solution', status: 'richtig', mark: levelMark(3, 24, 'check') };
}

/** @param order - the options as they stood on the front */
export function showChoiceResult(
    { options, explanations = {}, explanation, codeLanguage }: ChoiceCard,
    order: readonly number[],
    comparison: Comparison
): void {
    const rows = order.map((index) => {
        const text = options[index] ?? '';
        const { className, status, mark } = lookOf(index, comparison);
        const row = make(
            'div',
            `option-item ${className}`,
            mark,
            make('span', 'option-text', codeText(text, codeLanguage)),
            make('span', 'option-status', status)
        );
        const reason = explanations[index];
        if (reason) {
            explainOption(
                row,
                textWithoutMarks(text),
                codeText(plainExplanation(reason), codeLanguage)
            );
        }
        return row;
    });
    container.replaceChildren(...rows);
    if (explanation) {
        const className = 'option-explanation mc-card-explanation explained';
        container.append(make('div', className, plainExplanation(explanation)));
    }
    offerOptionExplanations();
    setHidden(container, false);
}
