/**
 * Builds the site into dist/. Every page becomes a single file: its scripts and
 * styles are bundled, minified and put inline, so a page is never shown with
 * the script of another version.
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, type BuildOptions, type Plugin, transform } from 'esbuild';
import { describeLibrary, isPublicDeck } from './library-manifest.ts';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const DIST = path.join(ROOT, 'dist');

/** Copied as they are. Everything else in the repository stays out of the site. */
const PUBLIC_FILES = ['manifest.json', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const PUBLIC_DIRECTORIES = ['fonts', 'vendor', 'audio'];

const SCRIPT_TAG = /<script src="(src\/[^"]+\.ts)"><\/script>/g;
const STYLE_TAG = /<link rel="stylesheet" href="([\w-]+\.css)" \/>/g;
/** Kept as they are when a page is made smaller. */
const VERBATIM_BLOCK = /(<(script|style|pre|textarea)\b.*?<\/\2>)/gs;

export interface SiteOptions {
    /** The relay for quiz and poll; without it the pages use the public one. */
    readonly relayUrl?: string | undefined;
    /** Readable output with source maps, for development. */
    readonly isDevelopment?: boolean;
}

/** What students' phones and the school's computers understand. */
const TARGET = 'es2022';

/** highlight.js and others are loaded by their own tags, not bundled. */
const noPackages: Plugin = {
    name: 'no-packages',
    setup(esbuild) {
        esbuild.onResolve({ filter: /^[^./]/ }, ({ path: name, kind }) =>
            kind === 'entry-point'
                ? undefined
                : { errors: [{ text: `Pages load "${name}" from vendor/, not as a package` }] }
        );
    },
};

async function bundle(
    entry: string,
    { relayUrl, isDevelopment = false }: SiteOptions
): Promise<string> {
    const options: BuildOptions = {
        absWorkingDir: ROOT,
        entryPoints: [entry],
        bundle: true,
        format: 'iife',
        target: TARGET,
        charset: 'utf8',
        minify: !isDevelopment,
        sourcemap: isDevelopment ? 'inline' : false,
        define: { __WS_URL__: relayUrl ? JSON.stringify(relayUrl) : 'undefined' },
        legalComments: 'none',
        plugins: [noPackages],
        logLevel: 'warning',
    };
    const { outputFiles } = await build({ ...options, write: false });
    const [output] = outputFiles;
    if (!output) throw new Error(`No output for ${entry}`);
    return output.text;
}

/** Replaces every match by what the function makes of its first group. */
async function replaceTags(
    html: string,
    tag: RegExp,
    replacement: (file: string) => Promise<string>
): Promise<string> {
    const files = Array.from(html.matchAll(tag), ([, file = '']) => file);
    const contents = await Promise.all(files.map((file) => replacement(file)));
    const byFile = new Map(files.map((file, index) => [file, contents[index] ?? '']));
    // A function, because "$&" in a script would mean something in a string.
    return html.replaceAll(tag, (_match, file: string) => byFile.get(file) ?? '');
}

async function inlineScript(file: string, options: SiteOptions): Promise<string> {
    // The HTML parser ends the script at the first closing tag, also in a string.
    const code = (await bundle(file, options)).replaceAll(/<\/(?=script)/gi, String.raw`<\/`);
    return `<script>${code.trim()}</script>`;
}

async function inlineStyle(file: string, { isDevelopment }: SiteOptions): Promise<string> {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    const { code } = await transform(source, {
        loader: 'css',
        target: TARGET,
        charset: 'utf8',
        minify: !isDevelopment,
    });
    return `<style>${code.trim()}</style>`;
}

function withoutIndentation(html: string): string {
    // Line breaks stay: they are spaces in the text.
    const lines = html.replaceAll(/<!--.*?-->/gs, '').split('\n');
    const [first = '', ...others] = lines;
    return [first, ...others.map((line) => line.trimStart())].join('\n').replaceAll(/\n+/g, '\n');
}

/** Without comments and indentation. */
function minifyHtml(html: string): string {
    return html
        .split(VERBATIM_BLOCK)
        .map((part, index) => {
            // The pattern has two groups: text, block, name of the block, text, …
            if (index % 3 === 2) return '';
            return index % 3 === 1 ? part : withoutIndentation(part);
        })
        .join('');
}

async function buildPage(page: string, options: SiteOptions): Promise<void> {
    const source = await readFile(path.join(ROOT, page), 'utf8');
    const minified = options.isDevelopment ? source : minifyHtml(source);
    const styled = await replaceTags(minified, STYLE_TAG, (file) => inlineStyle(file, options));
    const html = await replaceTags(styled, SCRIPT_TAG, (file) => inlineScript(file, options));
    await writeFile(path.join(DIST, page), html);
}

/** The music: only what the pages play, not its sources and alternatives. */
function isPublicFile(source: string): boolean {
    const name = path.basename(source);
    const isAudio = source.startsWith(path.join(ROOT, 'audio'));
    return !name.startsWith('_') && (!isAudio || /^[^.]+(?:\.opus)?$/.test(name));
}

async function copyPublicFiles(): Promise<void> {
    await Promise.all(
        [...PUBLIC_FILES, ...PUBLIC_DIRECTORIES].map((name) =>
            cp(path.join(ROOT, name), path.join(DIST, name), {
                recursive: true,
                filter: isPublicFile,
            })
        )
    );
}

async function buildDecks(): Promise<void> {
    const source = path.join(ROOT, 'decks');
    const target = path.join(DIST, 'decks');
    await mkdir(target);
    const decks = (await readdir(source)).filter((name) => isPublicDeck(name));
    await Promise.all(decks.map((name) => cp(path.join(source, name), path.join(target, name))));
    const manifest = await describeLibrary(source);
    await writeFile(path.join(target, 'library.json'), JSON.stringify(manifest));
}

async function buildServiceWorker(options: SiteOptions): Promise<void> {
    const code = await bundle('src/service-worker/main.ts', options);
    await writeFile(path.join(DIST, 'sw.js'), code);
}

export async function listPages(): Promise<string[]> {
    return (await readdir(ROOT)).filter((name) => name.endsWith('.html'));
}

export async function buildPages(options: SiteOptions): Promise<void> {
    const pages = await listPages();
    await Promise.all(pages.map((page) => buildPage(page, options)));
}

export async function buildSite(options: SiteOptions): Promise<void> {
    await rm(DIST, { recursive: true, force: true });
    await mkdir(DIST);
    await Promise.all([
        buildPages(options),
        copyPublicFiles(),
        buildDecks(),
        // In development it would show the previous version of a page first.
        options.isDevelopment ? undefined : buildServiceWorker(options),
    ]);
}
