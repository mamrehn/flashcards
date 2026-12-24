/** What the tests of the study app share. */
import { expect, type Locator, type Page } from '@playwright/test';
import type { Device } from './fixtures.ts';

/** The real policy of the site, and its service worker. */
export const LIKE_ONLINE = { enforceCsp: true, serviceWorkers: 'allow' } as const;

/** Chooses a file with this content, as in the dialog of the browser. */
export async function chooseFile(page: Page, name: string, content: unknown): Promise<void> {
    await page.setInputFiles('#file-input', {
        name,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(content)),
    });
}

export async function openApp(device: Device): Promise<Page> {
    const page = await device('cards', LIKE_ONLINE);
    await page.goto('/cards.html');
    return page;
}

/** Imports a deck. A single one is practised right away. */
export async function openDeck(
    device: Device,
    cards: readonly unknown[],
    name = 'deck.json'
): Promise<Page> {
    const page = await openApp(device);
    await chooseFile(page, name, { cards });
    return page;
}

/** What the app has saved under a key, parsed. */
export function stored(page: Page, key: string): Promise<unknown> {
    return page.evaluate((name) => {
        const value: unknown = JSON.parse(localStorage.getItem(name) ?? 'null');
        return value;
    }, key);
}

/** The option with exactly this text, on the front of the card. */
export function option(page: Page, text: string | RegExp): Locator {
    return page.locator('#options-container .option-item', {
        has: page.locator('.option-text', { hasText: text }),
    });
}

export async function answerChoice(page: Page, text: string | RegExp): Promise<void> {
    await option(page, text).click();
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toBeVisible();
}

const MANAGE_TAB = '#hub-tab-manage';

export async function openManageTab(page: Page): Promise<void> {
    await page.click(MANAGE_TAB);
}
