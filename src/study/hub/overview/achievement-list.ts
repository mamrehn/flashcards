import { make } from '../../../shared/dom.ts';
import type { Calibration } from '../../progress/calibration.ts';
import { GOAL } from '../../progress/knowledge.ts';
import type { StudyData } from '../../study-data.ts';
import { emptyNote } from './pieces.ts';
import type { Scope } from './scope.ts';

/** From here on, someone knows well what they know. */
const MIN_ESTIMATES = 10;
const GOOD_ESTIMATES = 80;

/** Those that belong to no single deck. */
function overallAchievements({ journal }: StudyData, { count, percent }: Calibration): string[] {
    const best = journal.achievements.bestSessionScore;
    const isGood = count >= MIN_ESTIMATES && percent !== null && percent >= GOOD_ESTIMATES;
    return [
        ...(isGood ? [`Du schätzt dich gut ein: ${percent} %`] : []),
        ...(best > 0 ? [`Beste Runde: ${best} % richtig`] : []),
    ];
}

export function achievementList(
    data: StudyData,
    { topic, decks }: Scope,
    calibration: Calibration
): HTMLElement {
    const mastered = Object.keys(data.journal.achievements.deckMastered)
        .filter((name) => decks.includes(name))
        .map((name) => `Gemeistert: ${data.decks.labelOf(name)}`);
    const all = [...mastered, ...(topic ? [] : overallAchievements(data, calibration))];
    return all.length === 0
        ? emptyNote(`Dein erster Erfolg: ein Deck mit Lernstand ${GOAL} %.`)
        : make('div', 'achv-list', ...all.map((text) => make('span', 'achv', text)));
}
