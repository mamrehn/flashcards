/**
 * How the options are laid out on the board, as large as the space allows: the
 * names of a class in four or five columns, a few places in two.
 *
 * @pure
 */
import type { QuestionLength } from '../wording.ts';

export interface OptionsLayout {
    readonly columns: number;
    /** In --u: the board is measured on a screen of 1920 × 1080. */
    readonly size: number;
    readonly isScrolling: boolean;
}

/** The room below a question, in --u. */
const HEIGHT: Readonly<Record<QuestionLength, number>> = { short: 700, medium: 640, long: 460 };
const WIDTH = 1824;
const GAP = 18;
const MAX_SIZE = 84;
/** Below this nobody can read it from the back row: rather scroll. */
const MIN_SIZE = 28;
/** Longer options are sentences, which wrap. */
const MAX_NAME_LENGTH = 42;

function layoutSentences(count: number): OptionsLayout {
    return { columns: count > 5 ? 2 : 1, size: count > 10 ? 32 : 46, isScrolling: count > 12 };
}

function sizeIn(columns: number, count: number, longest: number, height: number): number {
    const columnWidth = (WIDTH - GAP * (columns - 1)) / columns;
    const rowHeight = height / Math.ceil(count / columns) - GAP;
    return Math.floor(Math.min(MAX_SIZE, columnWidth / (longest * 0.56 + 1.2), rowHeight / 1.9));
}

export function layoutOptions(options: readonly string[], question: QuestionLength): OptionsLayout {
    const longest = Math.max(...options.map(({ length }) => length));
    if (longest > MAX_NAME_LENGTH) return layoutSentences(options.length);
    let best = { columns: 1, size: 0 };
    for (const columns of [2, 3, 4, 5, 6]) {
        const size = sizeIn(columns, options.length, longest, HEIGHT[question]);
        if (size > best.size) best = { columns, size };
    }
    return best.size < MIN_SIZE
        ? { columns: 5, size: 30, isScrolling: true }
        : { ...best, isScrolling: false };
}
