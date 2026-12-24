import { make } from '../../../shared/dom.ts';
import { goalBar } from '../../goal-bar.ts';
import type { StudyData } from '../../study-data.ts';
import { daysUntil } from './exam.ts';
import type { Scope } from './scope.ts';

function countdown(day: string, percent: number): HTMLElement {
    const days = daysUntil(day, new Date());
    const strong = (text: string): HTMLElement => make('strong', '', text);
    const lernstand = [', Lernstand ', strong(`${percent} %`)];
    const element = make('div', 'exam-countdown');
    if (days < 0) element.append('Der Prüfungstermin liegt in der Vergangenheit.');
    else if (days === 0) element.append(strong('Heute'), ' ist die Prüfung', ...lernstand);
    else if (days === 1) element.append(strong('Morgen'), ' ist die Prüfung', ...lernstand);
    else element.append('Noch ', strong(String(days)), ' Tage bis zur Prüfung', ...lernstand);
    return element;
}

function datePicker(day: string | null, onChange: (day: string | null) => void): HTMLElement {
    const input = make('input');
    input.type = 'date';
    input.id = 'exam-date-input';
    input.value = day ?? '';
    input.addEventListener('change', () => {
        onChange(input.value || null);
    });
    return make('label', 'exam-input-row', 'Prüfungstermin (optional): ', input);
}

/** @param onExamDate - there is one for all decks, so it is chosen where all are shown */
export function lernstandSection(
    data: StudyData,
    { topic, decks }: Scope,
    onExamDate: (day: string | null) => void
): HTMLElement {
    const { percent, attempted, total } = data.knowledgeOfDecks(decks);
    const { examDate } = data.journal;
    return make(
        'section',
        'progress-section',
        make(
            'div',
            'goal-head',
            make('h2', '', 'Lernstand'),
            make('p', 'goal-now', `${percent} %`)
        ),
        goalBar(percent, data.goalOfDecks(decks)).element,
        make('p', '', `${attempted} von ${total} Karten geübt`),
        ...(examDate ? [countdown(examDate, percent)] : []),
        ...(topic ? [] : [datePicker(examDate, onExamDate)])
    );
}
