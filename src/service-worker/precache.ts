/**
 * What the app needs to open without a network.
 *
 * Decks are not in here: they are fetched on demand and kept from then on. That
 * keeps the installation quick, and nobody carries every deck for the one they
 * want.
 */
export const PRECACHED_ASSETS: readonly string[] = [
    './',
    './index.html',
    './cards.html',
    './quiz.html',
    './poll.html',
    './library.html',
    './datenschutz.html',
    './manifest.json',
    './icon.svg',
    // The latin-ext font is left out: only some names need it.
    './fonts/SourceSans3-latin.woff2',
    './fonts/SourceCodePro-latin.woff2',
    './vendor/jszip-3.10.1.min.js',
    './vendor/qrcode-1.0.0.min.js',
    './vendor/marked-16.3.0.umd.min.js',
    './vendor/purify-3.2.7.min.js',
    './vendor/highlight-11.12.0.min.js',
];
