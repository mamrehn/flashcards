/**
 * What the end-to-end tests share.
 *
 * - `relay`: a relay of its own for every test, with `restart()` like a deploy
 *   or a crash in the middle of a lesson.
 * - `device(label, options)`: a page in a browser context of its own, one per
 *   phone or laptop, so that saved sessions stay on their device like in a real
 *   classroom. Errors on a page and native dialogs (an `alert` of injected
 *   script) fail the test.
 */
import {
    type BrowserContext,
    expect,
    type Locator,
    type Page,
    test as base,
} from '@playwright/test';
import { startRelay, stopRelay } from '../helpers/relay.ts';

export { expect } from '@playwright/test';

declare global {
    var WS_URL: string | undefined;
    /** Every connection the page has made. */
    var testSockets: WebSocket[];
}

export interface TestRelay {
    readonly url: string;
    /** Stops it the way a deploy does and brings it back on the same port. */
    readonly restart: () => Promise<void>;
}

interface DeviceOptions {
    /**
     * Quiz and poll cannot reach the local relay under the policy of the site,
     * which only allows the public one. Pages without it keep their policy.
     */
    readonly enforceCsp?: boolean;
    readonly serviceWorkers?: 'allow' | 'block';
}

export type Device = (label: string, options?: DeviceOptions) => Promise<Page>;

/**
 * Missing music, and what a test breaks on purpose: the line, or the storage.
 * Every browser has words of its own for it, and Safari mentions some things
 * that are fine, like a setting for the keyboard of Android.
 */
const EXPECTED_NOISE = new RegExp(
    [
        'favicon|404',
        'ERR_CONNECTION_REFUSED|WebSocket connection to',
        'establish a connection to the server at ws:|WebSocket error: Event',
        'Could not save',
        'interactive-widget',
        // Firefox: a test left the page while an icon was still loading.
        String.raw`Failed to load \S+\.png\S*\. A ServiceWorker intercepted`,
        // The card fits itself once more in the next frame.
        'ResizeObserver loop completed',
    ].join('|')
);

function prepareLivePage(url: string): void {
    class RememberedSocket extends WebSocket {
        constructor(address: string | URL) {
            super(address);
            testSockets.push(this);
        }
    }
    Object.assign(globalThis, { WS_URL: url, testSockets: [], WebSocket: RememberedSocket });
}

/** Cuts the line of a page, like a phone that loses its network for a moment. */
export function dropConnection(page: Page): Promise<void> {
    return page.evaluate(() => {
        for (const socket of globalThis.testSockets) socket.close();
    });
}

/** The next message finds the line of a page down, though the page has not noticed yet. */
export function breakConnection(page: Page): Promise<void> {
    return page.evaluate(() => {
        Object.defineProperty(globalThis.testSockets.at(-1), 'readyState', {
            value: WebSocket.CLOSED,
        });
    });
}

function collectErrors(page: Page, label: string, errors: string[]): void {
    page.on('pageerror', ({ message }) => {
        errors.push(`${label}: ${message}`);
    });
    page.on('console', (message) => {
        if (message.type() !== 'error' || EXPECTED_NOISE.test(message.text())) return;
        errors.push(`${label} console: ${message.text()}`);
    });
    page.on('dialog', (dialog) => {
        errors.push(`${label}: unexpected dialog "${dialog.message()}"`);
        void dialog.dismiss().catch(() => null);
    });
}

export const test = base.extend<{ relay: TestRelay; device: Device }>({
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the names of the fixtures here
    relay: async ({}, use) => {
        let relay = await startRelay();
        const { port } = relay;
        await use({
            url: `ws://127.0.0.1:${port}`,
            async restart() {
                await stopRelay(relay, 'SIGINT');
                relay = await startRelay(port);
            },
        });
        await stopRelay(relay);
    },

    device: async ({ browser, relay }, use) => {
        const errors: string[] = [];
        const contexts: BrowserContext[] = [];
        await use(async (label, { enforceCsp = false, serviceWorkers = 'block' } = {}) => {
            const context = await browser.newContext({ bypassCSP: !enforceCsp, serviceWorkers });
            contexts.push(context);
            await context.addInitScript(prepareLivePage, relay.url);
            const page = await context.newPage();
            collectErrors(page, label, errors);
            return page;
        });
        // A test may have closed some of them.
        await Promise.allSettled(contexts.map((context) => context.close()));
        expect(errors, 'pages must not log errors or open native dialogs').toEqual([]);
    },
});

/** How far a time bar is filled, in percent. */
export const filled = (bar: Locator): Promise<number> =>
    bar.evaluate((element: HTMLElement) => Number.parseFloat(element.style.width));
