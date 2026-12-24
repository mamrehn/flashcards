import { make } from '../../../shared/dom.ts';
import type { SessionEntry } from '../../progress/journal-entries.ts';
import { LEVELS_ROUND } from '../../round/round.ts';
import type { StudyData } from '../../study-data.ts';
import { cardCount } from '../../wording.ts';
import { emptyNote } from './pieces.ts';
import type { Scope } from './scope.ts';

const MAX_LISTED = 10;
const CONFIDENCE_WORDS = ['', 'niedrig', 'mittel', 'hoch'];

/** "24.12. 08:15" */
function timeOf({ endedAt }: SessionEntry): string {
    const time = new Date(endedAt);
    const day = time.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    return `${day} ${time.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
}

function resultOf({ cardsAnswered, avgScore, avgConfidence }: SessionEntry): string {
    const confidence =
        avgConfidence === null
            ? ''
            : `, Sicherheit ${CONFIDENCE_WORDS[Math.round(avgConfidence)] ?? ''}`;
    return `${cardCount(cardsAnswered)}, ${avgScore} %${confidence}`;
}

/** The last rounds, the latest first. */
export function sessionLog({ journal, decks }: StudyData, scope: Scope): HTMLElement {
    const sessions = journal.sessions
        .filter(
            ({ deckNames }) => !scope.topic || deckNames.some((name) => scope.decks.includes(name))
        )
        .toReversed()
        .slice(0, MAX_LISTED);
    if (sessions.length === 0) return emptyNote('Noch keine Runde gespielt.');
    const lines = sessions.map((session) => {
        const titles = session.deckNames.map((name) =>
            name === LEVELS_ROUND ? 'Wiederholung' : decks.titleOf(name)
        );
        return make(
            'div',
            'session-row',
            make('span', 'session-date', timeOf(session)),
            make('span', 'session-decks', [...new Set(titles)].join(', ')),
            make('span', 'session-meta', resultOf(session))
        );
    });
    return make('div', 'session-list', ...lines);
}
