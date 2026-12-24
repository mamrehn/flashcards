/** Code inside deck texts: `inline` or a fenced block of lines. */
export type CodePart =
    | { readonly kind: 'text' | 'code'; readonly text: string }
    | { readonly kind: 'block'; readonly text: string; readonly language: string };

const CODE = /\n?```(?:([\w#+-]*)\n)?([\S\s]*?)\n?```\n?|`([^\n`]+)`/g;

/**
 * Splits a deck text at its code. Nothing else of Markdown is read, because
 * `*` and `_` are part of what the decks are about (200*100, snake_case).
 */
export function codeParts(text: string): CodePart[] {
    const parts: CodePart[] = [];
    const addText = (value: string): void => {
        if (value) parts.push({ kind: 'text', text: value });
    };
    let end = 0;
    for (const match of text.matchAll(CODE)) {
        addText(text.slice(end, match.index));
        const [all, language = '', block = '', inline] = match;
        parts.push(
            inline === undefined
                ? { kind: 'block', text: block, language }
                : { kind: 'code', text: inline }
        );
        end = match.index + all.length;
    }
    addText(text.slice(end));
    return parts;
}

/** A deck text without the marks around its code, for labels and exports. */
export function textWithoutMarks(text: string): string {
    let plain = '';
    let previous: CodePart['kind'] | null = null;
    for (const { kind, text: part } of codeParts(text)) {
        const isOnNewLine = previous !== null && (kind === 'block' || previous === 'block');
        plain += isOnNewLine ? `\n${part}` : part;
        previous = kind;
    }
    return plain;
}
