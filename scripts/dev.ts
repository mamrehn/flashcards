/**
 * Serves the site and builds the pages again after each change:
 * `npm run dev`, optionally with WS_URL=ws://localhost:8080 for a local relay.
 */
import { watch, type WatchListener } from 'node:fs';
import path from 'node:path';
import { buildPages, buildSite, DIST, ROOT } from './lib/site.ts';
import { serveDirectory } from './lib/static-server.ts';

const DEFAULT_PORT = 8000;
/** An editor saves a file in several steps. */
const QUIET_MS = 100;

const options = { relayUrl: process.env['WS_URL'], isDevelopment: true };

async function rebuild(): Promise<void> {
    try {
        await buildPages(options);
        console.log('Built again');
    } catch {
        // esbuild has shown what is wrong; the next change tries again.
    }
}

/** @returns a listener that builds once after the last of several changes */
function rebuildWhenQuiet(): WatchListener<string> {
    let timer: NodeJS.Timeout | undefined;
    return (_event, file) => {
        if (!file || !/\.(?:ts|css|html)$/.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => void rebuild(), QUIET_MS);
    };
}

await buildSite(options);
const onChange = rebuildWhenQuiet();
watch(ROOT, onChange);
watch(path.join(ROOT, 'src'), { recursive: true }, onChange);
serveDirectory(DIST, Number(process.env['PORT'] ?? DEFAULT_PORT));
