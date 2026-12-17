/**
 * Input Sanitization Utility
 * Loaded via <script> tag on cards.html, library.html, quiz.html.
 * Exposes sanitizeHTML / sanitizePlayerName / sanitizeParsedJSON and the helpers
 * for code in deck texts (codeParts, textWithoutMarks, codeText, highlightCode) on
 * globalThis for use by cards.js, library.js, quiz.js.
 */

/**
 * Sanitize HTML string to prevent XSS attacks.
 * Uses textContent→innerHTML round-trip to HTML-entity-encode the input.
 * The returned string is safe for direct assignment to element.innerHTML.
 *
 * IMPORTANT: Do NOT chain this with other sanitize functions before display —
 * the output is already encoded, so a second pass would double-encode entities.
 * @param {string} input - The input string to sanitize
 * @returns {string} HTML-entity-encoded string safe for innerHTML assignment
 */
function sanitizeHTML(input) {
    if (typeof input !== 'string') {
        return '';
    }

    // Create a temporary div to leverage browser's HTML parsing
    const temp = document.createElement('div');
    temp.textContent = input; // textContent automatically escapes HTML
    return temp.innerHTML;
}

// Emoji and their glue characters (ZWJ, variation selectors, skin tones, flags,
// keycaps, tag sequences). Names are plain text; emoji belong in the avatar.
const PLAYER_NAME_EMOJI_RE =
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{200D}|\u{FE0E}|\u{FE0F}|\u{20E3}|[\u{E0020}-\u{E007F}]/gu;

/**
 * Sanitize a player name for quiz and poll. Keeps letters and digits of any
 * script (so "Ayşe", "Łukasz", "Nguyễn" survive) plus spaces and `' ’ - _ .`;
 * drops emoji, symbols, control and bidi characters, and caps stacked
 * combining marks. Mirrors sanitizeName in server/server.js.
 * @param {string} name - The player name to sanitize
 * @returns {string} Sanitized player name ('' when nothing usable is left)
 */
function sanitizePlayerName(name) {
    if (typeof name !== 'string') {
        return '';
    }
    const cleaned = name
        .slice(0, 500)
        .normalize('NFC')
        .replaceAll(PLAYER_NAME_EMOJI_RE, '')
        .replaceAll(/[^\p{L}\p{M}\p{N}\s'’\-_.]/gu, '')
        .replaceAll(/(\p{M}{2})\p{M}+/gu, '$1')
        .replaceAll(/\s+/g, ' ')
        .trim();
    return [...cleaned].slice(0, 50).join('').trim();
}

/**
 * Recursively strip prototype-pollution keys (__proto__, constructor, prototype)
 * from a parsed JSON object. Call this on any user-supplied JSON before assigning
 * it to application state.
 * @param {unknown} obj - The parsed JSON value to sanitize
 * @returns {unknown} The same structure with dangerous keys removed
 */
function sanitizeParsedJSON(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map((item) => sanitizeParsedJSON(item));

    const clean = {};
    for (const key of Object.keys(obj)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        clean[key] = sanitizeParsedJSON(obj[key]);
    }
    return clean;
}

/**
 * Source text as highlighted HTML plus the name of its language ("Python",
 * "C#"), or null when highlight.js does not know the language. highlight.js
 * escapes the text and only adds <span class="hljs-…">. It is looked up only
 * now: in the minified build the page scripts run before the deferred vendor
 * script.
 * @param {string} code
 * @param {unknown} language - e.g. "python", "csharp" or an alias such as "cs"
 * @returns {{html: string, label: string} | null}
 */
function highlightCode(code, language) {
    const name = typeof language === 'string' ? language.trim().toLowerCase() : '';
    const definition = code && name ? globalThis.hljs?.getLanguage(name) : null;
    if (!definition) return null;
    try {
        return {
            html: globalThis.hljs.highlight(code, { language: name, ignoreIllegals: true }).value,
            label: definition.name || name,
        };
    } catch {
        return null;
    }
}

/**
 * Split a deck text at its code: `inline` or a fenced block of lines. Nothing
 * else of Markdown is read, because * and _ are part of what the decks are
 * about (200*100, snake_case).
 * @param {unknown} text
 * @returns {Array<{kind: 'text'|'code'|'block', text: string, language?: string}>}
 */
function codeParts(text) {
    const source = String(text ?? '');
    const parts = [];
    const addText = (value) => {
        if (value) parts.push({ kind: 'text', text: value });
    };
    let end = 0;
    for (const match of source.matchAll(
        /\n?```(?:([\w#+-]*)\n)?([\S\s]*?)\n?```\n?|`([^\n`]+)`/g
    )) {
        addText(source.slice(end, match.index));
        const [all, language = '', block, inline] = match;
        if (inline === undefined) parts.push({ kind: 'block', text: block, language });
        else parts.push({ kind: 'code', text: inline });
        end = match.index + all.length;
    }
    addText(source.slice(end));
    return parts;
}

/**
 * A deck text without the marks around its code, for labels and exports.
 * @param {unknown} text
 * @returns {string}
 */
function textWithoutMarks(text) {
    let plain = '';
    let previous = null;
    for (const part of codeParts(text)) {
        if (previous && (part.kind === 'block' || previous === 'block')) plain += '\n';
        plain += part.text;
        previous = part.kind;
    }
    return plain;
}

/**
 * A deck text for the page, its code in <code> and highlighted. The elements
 * are allowed inside a <label> or <button>.
 * @param {unknown} text
 * @param {unknown} [language] - for code that names none itself
 * @returns {DocumentFragment}
 */
function codeText(text, language) {
    const fragment = document.createDocumentFragment();
    for (const part of codeParts(text)) {
        if (part.kind === 'text') {
            fragment.append(part.text);
            continue;
        }
        const el = document.createElement('code');
        el.className = part.kind === 'block' ? 'code code-block' : 'code';
        const highlighted = highlightCode(part.text, part.language || language);
        if (highlighted) el.innerHTML = highlighted.html;
        else el.textContent = part.text;
        fragment.append(el);
    }
    return fragment;
}

// Expose to other scripts loaded on the same page (cards.js, library.js, quiz.js).
globalThis.sanitizeHTML = sanitizeHTML;
globalThis.sanitizePlayerName = sanitizePlayerName;
globalThis.sanitizeParsedJSON = sanitizeParsedJSON;
globalThis.highlightCode = highlightCode;
globalThis.codeParts = codeParts;
globalThis.textWithoutMarks = textWithoutMarks;
globalThis.codeText = codeText;

// Node (tests) — the browser ignores this.
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { sanitizePlayerName, sanitizeParsedJSON, codeParts, textWithoutMarks };
}
