import { byId, make } from '../../shared/dom.ts';
import { typeIcon } from '../../shared/icons.ts';
import { CARD_TYPES } from '../card-types.ts';
import { type Topic, typesIn } from '../topics.ts';

const legend = byId('type-legend', HTMLElement);

/** Names the signs of the card types once above the list, only those that occur. */
export function showTypeLegend(topics: readonly Topic[]): void {
    const used = typesIn(topics.flatMap(({ cards }) => cards));
    // With a single type there is nothing to choose, so nothing to explain.
    legend.hidden = used.size < 2;
    legend.replaceChildren(
        ...CARD_TYPES.filter(({ type }) => used.has(type)).map(({ name, icon }) =>
            make('span', '', typeIcon(icon, 17), name)
        )
    );
}
