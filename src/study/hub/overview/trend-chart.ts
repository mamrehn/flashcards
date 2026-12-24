/** The Lernstand after every round, on its way to the goal. */
import { make } from '../../../shared/dom.ts';
import { emptyNote } from './pieces.ts';
import type { TrendPoint } from './scope.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** With more points the dots would touch: then the line alone carries the history. */
const MAX_DOTS = 16;

/** 2026-12-24 → "24.12." */
function dayOf({ date }: TrendPoint): string {
    const [, month, day] = date.split('-').map(Number);
    return `${day ?? ''}.${month ?? ''}.`;
}

/** In a box of 100 by 100, stretched to the size of the chart. */
function trendLine(points: readonly TrendPoint[], leftOf: (index: number) => string): Element {
    const svg = document.createElementNS(SVG, 'svg');
    svg.classList.add('progress-trend');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.classList.add('trend-line');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    const stops = points.map(
        ({ percent }, index) => `${leftOf(index)},${(100 - percent).toFixed(1)}`
    );
    path.setAttribute('d', `M${stops.join(' L')}`);
    svg.append(path);
    return svg;
}

export function trendChart(points: readonly TrendPoint[], goal: number): readonly HTMLElement[] {
    const first = points.at(0);
    const last = points.at(-1);
    if (!first || !last || points.length < 2) {
        return [emptyNote('Nach deiner zweiten Runde wächst hier deine Kurve.')];
    }
    const leftOf = (index: number): string => ((index * 100) / (points.length - 1)).toFixed(2);
    const goalLine = make('div', 'trend-goal', make('span', '', `Ziel ${goal} %`));
    goalLine.style.top = `${100 - goal}%`;
    const dots = points.map((point, index) => {
        const dot = make('span', 'trend-dot');
        dot.style.left = `${leftOf(index)}%`;
        dot.style.top = `${100 - point.percent}%`;
        dot.title = `${dayOf(point)} ${point.percent} %`;
        return dot;
    });
    const now = make('span', 'trend-last', `${last.percent} %`);
    now.style.top = `${100 - last.percent}%`;

    const chart = make(
        'div',
        'progress-trend-wrap',
        goalLine,
        trendLine(points, leftOf),
        ...(dots.length > MAX_DOTS ? [] : dots),
        now
    );
    chart.setAttribute('role', 'img');
    chart.setAttribute(
        'aria-label',
        `Lernstand von ${first.percent} auf ${last.percent} Prozent, Ziel ${goal} Prozent`
    );
    const days = make(
        'div',
        'progress-trend-labels',
        make('span', '', dayOf(first)),
        make('span', '', dayOf(last))
    );
    return [chart, days];
}
