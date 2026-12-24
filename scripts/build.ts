/** Builds the site into dist/. WS_URL sets the relay that quiz and poll use. */
import { buildSite } from './lib/site.ts';

await buildSite({ relayUrl: process.env['WS_URL'] });
console.log('Built dist/');
