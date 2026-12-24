/** Serves the built site for the end-to-end tests: node scripts/serve-dist.ts [port] */
import { DIST } from './lib/site.ts';
import { serveDirectory } from './lib/static-server.ts';

const DEFAULT_PORT = 4173;

serveDirectory(DIST, Number(process.argv[2] ?? DEFAULT_PORT));
