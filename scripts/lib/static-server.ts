/** Serves a directory the way GitHub Pages does. */
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.zip': 'application/zip',
    '.opus': 'audio/ogg',
    '.woff2': 'font/woff2',
};

interface ByteRange {
    readonly start: number;
    readonly end: number;
}

/**
 * A single range, like Pages: without it the browser cannot seek in music, and
 * the leaderboard goes on in the middle of its song.
 *
 * @returns undefined without a range that we understand
 */
function parseRange(header: string | undefined, size: number): ByteRange | undefined {
    const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
    if (first) {
        const end = last ? Math.min(Number(last), size - 1) : size - 1;
        return { start: Number(first), end };
    }
    return last ? { start: Math.max(0, size - Number(last)), end: size - 1 } : undefined;
}

/** @returns null for addresses outside of the directory */
function resolveFile(root: string, url: string): string | null {
    try {
        const pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
        const file = path.join(root, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
        return file.startsWith(root + path.sep) ? file : null;
    } catch {
        return null;
    }
}

function sendFile(
    { headers: { range: requested } }: IncomingMessage,
    response: ServerResponse,
    file: string,
    data: Buffer
): void {
    const headers = {
        'Content-Type':
            CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'bytes',
    };
    const range = parseRange(requested, data.length);
    if (!range) {
        response.writeHead(200, headers).end(data);
        return;
    }
    const { start, end } = range;
    if (start > end) {
        response.writeHead(416, { 'Content-Range': `bytes */${data.length}` }).end();
        return;
    }
    response
        .writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${data.length}` })
        .end(data.subarray(start, end + 1));
}

interface ServeOptions {
    /** Runs before each page is sent, e.g. to build it. */
    readonly beforePage?: () => Promise<void>;
}

async function answer(
    root: string,
    request: IncomingMessage,
    response: ServerResponse,
    { beforePage }: ServeOptions
): Promise<void> {
    const file = resolveFile(root, request.url ?? '/');
    if (!file) {
        response.writeHead(400).end();
        return;
    }
    if (file.endsWith('.html')) await beforePage?.();
    let data: Buffer;
    try {
        data = await readFile(file);
    } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
        return;
    }
    sendFile(request, response, file, data);
}

/** Only this computer can reach it. */
export function serveDirectory(root: string, port: number, options: ServeOptions = {}): Server {
    const server = createServer((request, response) => {
        void answer(root, request, response, options);
    });
    return server.listen(port, '127.0.0.1', () => {
        console.log(`Serving ${root} on http://127.0.0.1:${port}`);
    });
}
