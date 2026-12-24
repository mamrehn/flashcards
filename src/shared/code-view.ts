import { type CodePart, codeParts } from './code-text.ts';

interface HighlightedCode {
    /** Escaped by highlight.js, which only adds <span class="hljs-…">. */
    readonly html: string;
    /** The language as people write it: "Python", "C#". */
    readonly label: string;
}

/**
 * Highlights a source text, or returns null when highlight.js does not know
 * the language. The library is looked up only now: in the built pages our
 * scripts run before the deferred vendor scripts.
 * @param language - e.g. "python", "csharp" or an alias such as "cs"
 */
export function highlightCode(code: string, language: string): HighlightedCode | null {
    const name = language.trim().toLowerCase();
    const { hljs } = globalThis;
    const definition = code && name ? hljs?.getLanguage(name) : undefined;
    if (!hljs || !definition) return null;
    try {
        const { value } = hljs.highlight(code, { language: name, ignoreIllegals: true });
        return { html: value, label: definition.name ?? name };
    } catch {
        return null;
    }
}

function codeElement(part: CodePart, language: string): HTMLElement {
    const element = document.createElement('code');
    element.className = part.kind === 'block' ? 'code code-block' : 'code';
    const own = part.kind === 'block' ? part.language : '';
    const highlighted = highlightCode(part.text, own || language);
    if (highlighted) element.innerHTML = highlighted.html;
    else element.textContent = part.text;
    return element;
}

/**
 * A deck text for the page, its code in <code> and highlighted. The elements
 * are allowed inside a <label> or <button>.
 * @param language - for code that names none itself
 */
export function codeText(text: string, language = ''): DocumentFragment {
    const fragment = document.createDocumentFragment();
    for (const part of codeParts(text)) {
        fragment.append(part.kind === 'text' ? part.text : codeElement(part, language));
    }
    return fragment;
}

/** Fills the <pre> for the code of a question, or hides it when there is none. */
export function showCode(element: HTMLElement, code: string, language: string): void {
    const highlighted = highlightCode(code, language);
    if (highlighted) {
        element.innerHTML = highlighted.html;
        element.dataset['language'] = highlighted.label;
    } else {
        element.textContent = code;
        delete element.dataset['language'];
    }
    element.classList.toggle('hidden', !code);
}
