/**
 * Serves the site for development: `npm run dev`, optionally with
 * WS_URL=ws://localhost:8080 for a local relay. The pages are built whenever
 * one is loaded, so a reload always shows the current source.
 */
import { buildPages, buildSite, DIST } from './lib/site.ts';
import { serveDirectory } from './lib/static-server.ts';

const DEFAULT_PORT = 8000;

const options = { relayUrl: process.env['WS_URL'], isDevelopment: true };

async function rebuild(): Promise<void> {
    try {
        await buildPages(options);
    } catch {
        // esbuild has shown what is wrong; until then the last version stays.
    }
}

await buildSite(options);
serveDirectory(DIST, Number(process.env['PORT'] ?? DEFAULT_PORT), { beforePage: rebuild });
