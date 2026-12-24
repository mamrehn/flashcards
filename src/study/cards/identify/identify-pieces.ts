import { canonicalLabel, type IdentifyCard } from '../../../deck/card.ts';
import { byId, make, setHidden } from '../../../shared/dom.ts';

const elements = {
    picture: byId('identify-media', HTMLElement),
    result: byId('identify-result-container', HTMLElement),
};

export function photo(className: string, source: string, description: string): HTMLImageElement {
    const image = make('img', className);
    image.alt = description;
    image.src = source;
    return image;
}

/** The picture that the question is about. */
export function showPicture({ media, identify }: IdentifyCard): void {
    if (media === null) return;
    const picture = photo('identify-photo', media, identify.prompt);
    picture.loading = 'lazy';
    elements.picture.replaceChildren(picture);
    setHidden(elements.picture, false);
}

/** The picture together with its name. */
export function showSolution(card: IdentifyCard): void {
    const name = canonicalLabel(card);
    elements.result.replaceChildren(
        ...(card.media === null ? [] : [photo('identify-reveal-photo', card.media, name)]),
        make('span', 'answer-label', 'Richtig ist'),
        make('div', 'identify-reveal-name', name)
    );
    setHidden(elements.result, false);
}
