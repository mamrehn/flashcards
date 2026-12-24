/** Texts from decks and people. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { codeParts, longestLine, textWithoutMarks } from '../../../src/shared/code-text.ts';
import { highlightCode } from '../../../src/shared/code-view.ts';
import { levelOfPercent } from '../../../src/shared/level.ts';
import { sanitizePlayerName } from '../../../src/shared/player-name.ts';

describe('code inside a text', () => {
    const block = '```python\nif x:\n    print(x)\n```';

    test('is `inline` or a fenced block', () => {
        assert.deepEqual(codeParts(block), [
            { kind: 'block', text: 'if x:\n    print(x)', language: 'python' },
        ]);
        assert.deepEqual(codeParts('Mit `push`, wie in JavaScript'), [
            { kind: 'text', text: 'Mit ' },
            { kind: 'code', text: 'push' },
            { kind: 'text', text: ', wie in JavaScript' },
        ]);
        assert.deepEqual(codeParts('```\na\n\nb\n```'), [
            { kind: 'block', text: 'a\n\nb', language: '' },
        ]);
    });

    // All of this is content of real decks, not Markdown.
    for (const text of [
        '200*100',
        '/* Tür */',
        '**kwargs',
        'a_b_c',
        '# Kommentar',
        'ein ` allein',
    ]) {
        test(`"${text}" is no code`, () => {
            assert.deepEqual(codeParts(text), [{ kind: 'text', text }]);
        });
    }

    test('without its marks it keeps its lines', () => {
        const text = `Erst\n${block}\ndann`;
        assert.equal(textWithoutMarks(text), 'Erst\nif x:\n    print(x)\ndann');
        assert.equal(longestLine(['kurz', text]), '    print(x)'.length);
    });

    test('is highlighted in the languages the library knows, and always escaped', async () => {
        const code = 'if x < 3:\n    print("<b>")';
        // The library may be missing, e.g. while the page still loads.
        assert.equal(highlightCode(code, 'python'), null);

        // Like a <script>: it leaves its global behind.
        // eslint-disable-next-line sonarjs/code-eval -- our own copy in vendor/
        runInThisContext(await readFile('vendor/highlight-11.12.0.min.js', 'utf8'));
        const python = highlightCode(code, 'Python');
        assert.equal(python?.label, 'Python');
        assert.match(python.html, /<span class="hljs-keyword">if<\/span>/);
        assert.match(python.html, /&lt;b&gt;/);
        assert.doesNotMatch(python.html, /<b>/);
        assert.equal(highlightCode('int x = 1;', 'cs')?.label, 'C#');
        assert.equal(highlightCode('x', 'klingon'), null);
        assert.equal(highlightCode('x', ''), null);
    });
});

describe('the name of a player', () => {
    test('may be written in any script', () => {
        for (const name of ['Ayşe', 'Łukasz Nguyễn', 'Zoë Müller-Groß', "D'Angelo", 'Олена']) {
            assert.equal(sanitizePlayerName(name), name);
        }
    });

    test('has no emoji, no symbols, no markup', () => {
        assert.equal(sanitizePlayerName('Anna 😀'), 'Anna');
        assert.equal(sanitizePlayerName('👍🏽 Tom'), 'Tom');
        assert.equal(sanitizePlayerName('<b>Ben</b>'), 'bBenb');
        // Nothing usable is left, so the form refuses it.
        assert.equal(sanitizePlayerName('😀🇩🇪'), '');
    });

    test('is composed, trimmed, and not too long', () => {
        assert.equal(sanitizePlayerName('Mu\u{0308}ller'), 'Müller');
        assert.equal(sanitizePlayerName('  a   b  '), 'a b');
        assert.equal(sanitizePlayerName('x'.repeat(80)).length, 50);
        // Stacked marks ("Zalgo") reach into the lines around them.
        assert.equal(
            sanitizePlayerName('a\u{0301}\u{0302}\u{0303}\u{0304}'),
            '\u{E1}\u{0302}\u{0303}'
        );
    });
});

test('the goal is the border to the highest level', () => {
    assert.deepEqual(
        [0, 29, 30, 59, 60, 84, 85].map((percent) => levelOfPercent(percent)),
        [0, 0, 1, 1, 2, 2, 3]
    );
    assert.equal(levelOfPercent(90, 95), 2);
});
