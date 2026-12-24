/** Every element that a script asks for by its id is on the page, and is of the right kind. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import ts from 'typescript';
import { listPages, ROOT } from '../../scripts/lib/site.ts';
import { reachableModules, readModules } from '../../scripts/lib/source-modules.ts';

interface Lookup {
    readonly id: string;
    readonly type: string;
    readonly file: string;
}

/** Classes that several tags share, or that are named differently than their tag. */
const TAG_CLASSES: Readonly<Record<string, string>> = {
    a: 'HTMLAnchorElement',
    img: 'HTMLImageElement',
    p: 'HTMLParagraphElement',
    ul: 'HTMLUListElement',
    ol: 'HTMLOListElement',
    li: 'HTMLLIElement',
    textarea: 'HTMLTextAreaElement',
};

function classOfTag(tag: string): string {
    return TAG_CLASSES[tag] ?? `HTML${tag.charAt(0).toUpperCase()}${tag.slice(1)}Element`;
}

/** The calls byId('some-id', HTMLSomeElement) of a module. */
function findLookups(source: ts.SourceFile, file: string): Lookup[] {
    const lookups: Lookup[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && node.expression.getText(source) === 'byId') {
            const [id, type] = node.arguments;
            if (id && type && ts.isStringLiteral(id)) {
                lookups.push({ id: id.text, type: type.getText(source), file });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return lookups;
}

const modules = await readModules(['src']);
const pages = await listPages();

for (const page of pages) {
    const html = await readFile(path.join(ROOT, page), 'utf8');
    const elements = Array.from(html.matchAll(/<([\da-z]+)\b[^>]*?\sid="([^"]+)"/g), (match) => ({
        tag: match[1] ?? '',
        id: match[2] ?? '',
    }));
    const scripts = Array.from(
        html.matchAll(/<script src="(src\/[^"]+)"/g),
        (match) => match[1] ?? ''
    );

    describe(page, () => {
        it('no id is used twice', () => {
            const ids = elements.map(({ id }) => id);
            assert.deepEqual(
                ids.filter((id, index) => ids.indexOf(id) !== index),
                []
            );
        });

        it('its scripts find their elements', () => {
            const tags = new Map(elements.map(({ id, tag }) => [id, tag]));
            const files = new Set(
                scripts.flatMap((script) => [...reachableModules(modules, script)])
            );
            const missing = [...files]
                .flatMap((file) => {
                    const module = modules.get(file);
                    assert.ok(module, `${page} loads ${file}, which does not exist`);
                    return findLookups(module.source, file);
                })
                .filter(({ id, type }) => {
                    const tag = tags.get(id);
                    return !tag || (type !== 'HTMLElement' && type !== classOfTag(tag));
                });
            assert.deepEqual(missing, []);
        });
    });
}
