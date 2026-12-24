/** Reads our TypeScript modules without running them, for the checks. */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { ROOT } from './site.ts';

export interface Import {
    readonly target: string;
    readonly isTypeOnly: boolean;
}

/** All paths are relative to the repository, with `/`. */
export interface SourceModule {
    readonly file: string;
    readonly text: string;
    readonly source: ts.SourceFile;
    readonly imports: readonly Import[];
}

function isTypeOnlyImport(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
    return ts.isExportDeclaration(statement)
        ? statement.isTypeOnly
        : statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
}

function readImports(source: ts.SourceFile, file: string): Import[] {
    return source.statements.flatMap((statement) => {
        if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
        const specifier = statement.moduleSpecifier;
        if (!specifier || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) {
            return [];
        }
        const target = path.posix.join(path.posix.dirname(file), specifier.text);
        return [{ target, isTypeOnly: isTypeOnlyImport(statement) }];
    });
}

async function readModule(file: string): Promise<SourceModule> {
    const text = await readFile(path.join(ROOT, file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    return { file, text, source, imports: readImports(source, file) };
}

async function listSources(directory: string): Promise<string[]> {
    const entries = await readdir(path.join(ROOT, directory), { recursive: true });
    return entries
        .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
        .map((name) => path.posix.join(directory, name.split(path.sep).join('/')));
}

export type ModuleMap = ReadonlyMap<string, SourceModule>;

export async function readModules(directories: readonly string[]): Promise<ModuleMap> {
    const files = await Promise.all(directories.map((directory) => listSources(directory)));
    const modules = await Promise.all(files.flat().map((file) => readModule(file)));
    return new Map(modules.map((module) => [module.file, module]));
}

/** Everything that runs when a module runs, itself included. */
export function reachableModules(
    modules: ModuleMap,
    file: string,
    seen = new Set<string>()
): Set<string> {
    if (seen.has(file)) return seen;
    seen.add(file);
    const imports = modules.get(file)?.imports ?? [];
    for (const { target, isTypeOnly } of imports) {
        if (!isTypeOnly) reachableModules(modules, target, seen);
    }
    return seen;
}
