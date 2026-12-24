import { logger } from './logger.ts';

async function register(): Promise<void> {
    try {
        await navigator.serviceWorker.register('./sw.js');
    } catch (error) {
        logger.log('Service worker registration failed:', error);
    }
}

/**
 * Registers the service worker, so the page also opens offline and can be
 * installed. Every page does it: many people land on a quiz or poll through a
 * shared link and never see another page.
 */
export function registerServiceWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    // Not before the page itself is there.
    addEventListener('load', () => void register());
}
