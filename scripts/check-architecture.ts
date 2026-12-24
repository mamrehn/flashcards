/**
 * Checks what no compiler checks: which module may use which other one.
 *
 * - Nothing imports in a circle, so every module can be read on its own.
 * - Every folder uses only the folders below it (see LAYERS).
 * - Modules marked `@pure` in their first comment never reach the page, not even
 *   through another module: they run in Node, in tests and in the build.
 */
import ts from 'typescript';
import {
    type ModuleMap,
    reachableModules,
    readModules,
    type SourceModule,
} from './lib/source-modules.ts';

/** What each folder may import, besides itself. */
const LAYERS: Readonly<Record<string, readonly string[]>> = {
    'src/shared': [],
    'src/theme': [],
    'src/deck': ['src/shared'],
    // Of the relay only the types of its messages: it is a program of its own.
    'src/live': ['src/shared', 'src/theme', 'server/src'],
    'src/home': ['src/shared'],
    'src/privacy': ['src/shared'],
    'src/service-worker': [],
    'src/library': ['src/shared', 'src/deck'],
    'src/study': ['src/shared', 'src/deck'],
    'src/poll': ['src/shared', 'src/theme', 'src/live', 'server/src'],
    'src/quiz': ['src/shared', 'src/theme', 'src/live', 'src/deck', 'server/src'],
    'server/src': [],
};

const PAGE_GLOBALS = new Set([
    'document',
    'window',
    'localStorage',
    'sessionStorage',
    'location',
    'history',
    'navigator',
    'HTMLElement',
    'requestAnimationFrame',
    'matchMedia',
    'WebSocket',
    'Audio',
]);

function layerOf(file: string): string {
    return file.split('/').slice(0, 2).join('/');
}

function layerProblems({ file, imports }: SourceModule): string[] {
    const layer = layerOf(file);
    const allowed = LAYERS[layer];
    if (!allowed) return [`${file}: the folder ${layer} is missing in LAYERS`];
    return imports.flatMap(({ target, isTypeOnly }) => {
        const targetLayer = layerOf(target);
        if (targetLayer === layer) return [];
        if (!allowed.includes(targetLayer)) return [`${file} must not import ${target}`];
        return targetLayer === 'server/src' && !isTypeOnly
            ? [`${file} may only import types from ${target}`]
            : [];
    });
}

/** The names that a module gives to its own variables, such as `history`. */
function ownNames(source: ts.SourceFile): ReadonlySet<string> {
    const names = new Set<string>();
    const visit = (node: ts.Node): void => {
        const isBinding =
            ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node);
        if (isBinding && ts.isIdentifier(node.name)) names.add(node.name.text);
        ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
    return names;
}

/** The name of a property in `a.name`, `{ name: value }` or `const { name: other }`. */
function propertyNameIn(node: ts.Node): ts.Node | undefined {
    if (ts.isPropertyAccessExpression(node) || ts.isPropertyAssignment(node)) return node.name;
    return ts.isBindingElement(node) ? node.propertyName : undefined;
}

/** The first use of the page. Names in types and of properties do not count. */
function findPageAccess(source: ts.SourceFile): string | undefined {
    const own = ownNames(source);
    let found: string | undefined;
    const visit = (node: ts.Node): void => {
        if (found !== undefined || ts.isTypeNode(node)) return;
        const isPropertyName = propertyNameIn(node.parent) === node;
        if (
            ts.isIdentifier(node) &&
            PAGE_GLOBALS.has(node.text) &&
            !own.has(node.text) &&
            !isPropertyName
        ) {
            found = node.text;
        }
        ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
    return found;
}

function isMarkedPure({ text }: SourceModule): boolean {
    return /^\/\*\*(?:(?!\*\/).)*@pure\b/s.test(text);
}

function purityProblems(modules: ModuleMap): string[] {
    const pageAccess = new Map(
        [...modules].map(([file, { source }]) => [file, findPageAccess(source)])
    );
    return [...modules.values()]
        .filter((module) => isMarkedPure(module))
        .flatMap(({ file }) =>
            [...reachableModules(modules, file)]
                .filter((reached) => pageAccess.get(reached) !== undefined)
                .map((reached) => `${file} is @pure, but ${reached} uses the page`)
        );
}

/** Circles of types alone are harmless for the program, but not for the reader. */
function findCircles(modules: ModuleMap): string[] {
    const finished = new Set<string>();
    const problems: string[] = [];
    const visit = (file: string, trail: readonly string[]): void => {
        if (trail.includes(file)) {
            problems.push(`Circle: ${[...trail.slice(trail.indexOf(file)), file].join(' → ')}`);
            return;
        }
        if (finished.has(file)) return;
        const imports = modules.get(file)?.imports ?? [];
        for (const { target } of imports) visit(target, [...trail, file]);
        finished.add(file);
    };
    for (const file of modules.keys()) visit(file, []);
    return problems;
}

const modules = await readModules(['src', 'server/src']);
const problems = [
    ...[...modules.values()].flatMap((module) => layerProblems(module)),
    ...purityProblems(modules),
    ...findCircles(modules),
];
for (const problem of problems) console.error(`✗ ${problem}`);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${modules.size} modules: no circles, all layers respected`);
