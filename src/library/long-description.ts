/** The long description of a deck, written in Markdown by its author. */
import { make } from '../shared/dom.ts';

/**
 * Markdown needs no more than this. A deck may come from anywhere, so the
 * result of the parser is cleaned again.
 */
const SANITIZE_OPTIONS = {
    ALLOWED_TAGS: [
        'a',
        'b',
        'blockquote',
        'br',
        'code',
        'em',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'hr',
        'i',
        'li',
        'ol',
        'p',
        'pre',
        'strong',
        'ul',
    ],
    ALLOWED_ATTR: ['href', 'title'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#|\/)/i,
};

/** @returns null without a text, or when the libraries for it are not there */
export function longDescription(markdown = ''): HTMLElement | null {
    const { marked, DOMPurify } = globalThis;
    if (markdown.trim() === '' || !marked || !DOMPurify) return null;
    const html = marked.parse(markdown, { gfm: true, breaks: false, async: false });
    const body = make('div', 'detail-long-description-body');
    body.innerHTML = DOMPurify.sanitize(html, SANITIZE_OPTIONS);
    // Links to other sites (e.g. chapters of the course book) open in a new
    // tab, so the page of the deck stays where the student left it.
    for (const link of body.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    }
    return make('section', 'detail-section', make('h2', '', 'Themenüberblick'), body);
}
