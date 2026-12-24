/** What the student has reached, section by section. */
import { byId } from '../../../shared/dom.ts';
import { type DeckCard, keyOf } from '../../deck-card.ts';
import { type Calibration, calibrationOf } from '../../progress/calibration.ts';
import type { RoundSource } from '../../round/round.ts';
import type { StudyData } from '../../study-data.ts';
import { searchTopics } from '../../topics.ts';
import { achievementList } from './achievement-list.ts';
import { lernstandSection } from './lernstand-section.ts';
import { levelList } from './level-list.ts';
import { section } from './pieces.ts';
import { type Scope, scopeOf, trendOf } from './scope.ts';
import { scopeChips } from './scope-chips.ts';
import { selfAssessment } from './self-assessment.ts';
import { sessionLog } from './session-log.ts';
import { trendChart } from './trend-chart.ts';
import { weakSpotList } from './weak-spot-list.ts';
import { findWeakSpots } from './weak-spots.ts';

const content = byId('progress-content', HTMLElement);

export interface OverviewOptions {
    readonly data: StudyData;
    /** Whether students are asked how sure they are. */
    readonly asksConfidence: () => boolean;
    readonly onPractise: (source: RoundSource) => void;
}

export class Overview {
    readonly #options: OverviewOptions;
    /** The title of the topic that is shown; null for everything. */
    #chosen: string | null = null;

    constructor(options: OverviewOptions) {
        this.#options = options;
    }

    show(): void {
        const { data, asksConfidence } = this.#options;
        const topics = searchTopics(data.decks.topics, '');
        const scope = scopeOf(topics, this.#chosen);
        const { topic, decks } = scope;
        const cards = data.decks.cardsOf(decks);
        const calibration = this.#calibrationOf(scope, cards);
        const spots = findWeakSpots(topic ? [topic] : topics, (some) => data.knowledgeOf(some));
        content.replaceChildren(
            ...scopeChips(topics, scope, (title) => {
                this.#chosen = title;
                this.show();
            }),
            lernstandSection(data, scope, (day) => {
                data.journal.setExamDate(day);
                this.show();
            }),
            section(
                'Lernstand nach jeder Runde',
                ...trendChart(trendOf(data.journal.snapshots, scope), data.goalOfDecks(decks))
            ),
            section('So fest sitzen deine Karten', ...levelList(data.levelsOf(cards))),
            section(
                'Das wackelt am meisten',
                ...weakSpotList(spots, (worst) => {
                    this.#practise(worst);
                })
            ),
            section('Selbsteinschätzung', ...selfAssessment(calibration, asksConfidence())),
            section('Erfolge', achievementList(data, scope, calibration)),
            section('Letzte Runden', sessionLog(data, scope))
        );
    }

    /** For everything, the answers to cards that are gone count too. */
    #calibrationOf({ topic }: Scope, cards: readonly DeckCard[]): Calibration {
        const { progress } = this.#options.data;
        const list = topic
            ? progress.ofAll(cards).filter((entry) => entry !== undefined)
            : progress.entries.map(([, entry]) => entry);
        return calibrationOf(list);
    }

    /** A card in several categories is asked once. */
    #practise(worst: readonly DeckCard[]): void {
        const cards = [...new Map(worst.map((card) => [keyOf(card), card])).values()];
        const decks = [...new Set(cards.map(({ deck }) => deck))];
        this.#options.onPractise({ kind: 'decks', decks, cards });
    }
}
