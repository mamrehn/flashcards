/**
 * Our own small drawings, shared by all pages. All of them are decorative
 * (aria-hidden): the text beside them carries the meaning. The colours come
 * from theme.css.
 */
import { DECKS_LARGE, DECKS_SMALL, LINES, TYPES } from './icon-paths.ts';
import type { Level } from './level.ts';

export type IconName = keyof typeof LINES;
export type TypeIconName = keyof typeof TYPES;
type DeckSign = keyof typeof DECKS_SMALL;

const SVG = 'http://www.w3.org/2000/svg';
/** From this size on a deck sign has room for its detailed drawing. */
const LARGE_FROM_PX = 40;

// First match wins: "MAC_IP_Subnetting" is about addresses, a CPS deck with
// Linux and Python chapters is about CPS.
const DECK_WORDS: readonly (readonly [RegExp, DeckSign])[] = [
    [/flag/i, 'flag'],
    [/plusr|bild|video|bewegung|kamera|film/i, 'pib'],
    [/cps|cyber/i, 'cps'],
    [/subnet|ip-adress|ipv4|_ip_|mac-adress/i, 'ip'],
    [/wlan|wi-?fi|funk/i, 'wlan'],
    [/switch|vlan/i, 'switch'],
    [/netzwerkplan|nw_planung|topologie|netzwerk/i, 'plan'],
    [/rest|http|api/i, 'rest'],
    [/linux|bash|shell|terminal/i, 'linux'],
    [/python|programmier/i, 'py'],
];

/** "Fast" has one tick, "Sitzt" two: the sign alone tells the levels apart. */
export const LEVEL_ICONS: Readonly<Record<Level, IconName>> = {
    0: 'loop',
    1: 'wave',
    2: 'check',
    3: 'dcheck',
};

interface Canvas {
    readonly size: number;
    /** Side of the viewBox. */
    readonly grid: number;
    /** Line width on that grid. */
    readonly stroke: number;
}

/** @param body - trusted markup from icon-paths.ts */
function draw(body: string, { size, grid, stroke }: Canvas): SVGSVGElement {
    const svg = document.createElementNS(SVG, 'svg');
    const attributes = {
        class: 'icon',
        width: size,
        height: size,
        viewBox: `0 0 ${grid} ${grid}`,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': stroke,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        focusable: 'false',
    };
    for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, String(value));
    svg.innerHTML = body;
    return svg;
}

/** A line icon for a button or a line of text. */
export function icon(name: IconName, size = 22, stroke = 2.4): SVGSVGElement {
    return draw(`<path d="${LINES[name]}"/>`, { size, grid: 24, stroke });
}

/** Which sign a deck gets, from the words of its title, file name and unit. */
function deckSign(words: string): DeckSign {
    return DECK_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? 'mehr';
}

/** The sign of a deck, in a simpler drawing when small so it stays legible. */
export function deckIcon(words: string, size = 24): SVGSVGElement {
    const sign = deckSign(words);
    const svg =
        size > LARGE_FROM_PX
            ? draw(DECKS_LARGE[sign], { size, grid: 48, stroke: 2.2 })
            : draw(DECKS_SMALL[sign], { size, grid: 24, stroke: 2.4 });
    svg.classList.add('deck-icon');
    return svg;
}

/** The sign of a card type: multiple choice, free text, matching, picture. */
export function typeIcon(type: TypeIconName, size = 18): SVGSVGElement {
    return draw(`<path d="${TYPES[type]}"/>`, { size, grid: 24, stroke: 2.3 });
}

/**
 * Round mark: how well something sits.
 * @param sign - another icon, e.g. 'lens' for a wrong answer
 */
export function levelMark(
    level: Level,
    diameter = 26,
    sign: IconName = LEVEL_ICONS[level]
): HTMLSpanElement {
    const mark = document.createElement('span');
    mark.className = 'level-mark';
    mark.dataset['level'] = String(level);
    mark.style.width = `${diameter}px`;
    mark.style.height = `${diameter}px`;
    mark.append(icon(sign, Math.round(diameter * 0.62), 3.2));
    return mark;
}

/** A mark that tells screen readers what the words beside it leave out. */
function namedMark(level: Level, diameter: number, sign: IconName, name: string): HTMLSpanElement {
    const mark = levelMark(level, diameter, sign);
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', name);
    return mark;
}

/** "Right", for words that do not say it. */
export const rightMark = (diameter: number): HTMLSpanElement =>
    namedMark(3, diameter, 'check', 'Richtig');

/** "Not right", for words that do not say it. */
export const wrongMark = (diameter: number): HTMLSpanElement =>
    namedMark(0, diameter, 'lens', 'Nicht richtig');

/**
 * Right after a mistake: the magnifier of a wrong answer with a tick in its
 * lens. The tick is a path of its own, so a page can draw it last (cards.css:
 * .solved-mark).
 */
export function solvedMark(diameter = 38): HTMLSpanElement {
    const mark = levelMark(3, diameter);
    mark.classList.add('solved-mark');
    const lens = '<path d="M10.5 2a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM17 17l5 5"/>';
    const tick = '<path class="solved-tick" pathLength="1" d="M6.8 10.8l2.7 2.7 4.800-5.4"/>';
    const size = Math.round(diameter * 0.64);
    mark.replaceChildren(draw(lens + tick, { size, grid: 24, stroke: 2.5 }));
    return mark;
}

const isIconName = (name: string | undefined): name is IconName =>
    name !== undefined && Object.hasOwn(LINES, name);

/** Static markup asks for an icon with <i data-icon="check" data-size="20">. */
export function drawStaticIcons(): void {
    for (const placeholder of document.querySelectorAll<HTMLElement>('i[data-icon]')) {
        const { icon: name, size, stroke } = placeholder.dataset;
        if (!isIconName(name)) continue;
        placeholder.replaceWith(icon(name, Number(size) || undefined, Number(stroke) || undefined));
    }
}
