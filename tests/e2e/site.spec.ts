/** The start page and the library, and what the site keeps for later. */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { LIKE_ONLINE } from './study-app.ts';

test('start page and library load everything from this site', async ({ device, baseURL }) => {
    const page = await device('site', LIKE_ONLINE);
    const external: string[] = [];
    page.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith(String(baseURL)) && !url.startsWith('data:')) external.push(url);
    });

    await page.goto('/index.html');
    const icons = page.locator('.door-art svg');
    await expect(icons).toHaveCount(2);
    const boxes = await Promise.all([0, 1].map((index) => icons.nth(index).boundingBox()));
    for (const box of boxes) expect(box?.width).toBeGreaterThan(10);
    await expect(page.locator('a[href="datenschutz.html"]')).toHaveCount(1);

    await page.goto('/library.html');
    await expect(page.locator('.deck-card').first()).toBeVisible();
    // The long description of a deck needs both libraries.
    await page.locator('.deck-card-link').first().click();
    await expect(page).toHaveTitle(/ – Lernkarten-Bibliothek$/);
    expect(external, 'no request may leave the site').toEqual([]);
});

/** Something to see on every page. */
const SIGHTS = {
    '/cards.html': '#drop-zone',
    '/library.html': '.deck-card',
    '/quiz.html': '#host-btn',
    '/poll.html': '#host-btn',
    '/datenschutz.html': 'h1',
    '/index.html': '#study-btn',
};

test('every page opens without a network once it was visited', async ({ device }) => {
    const page = await device('offline', LIKE_ONLINE);
    await page.goto('/index.html');
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The list of the library is kept as soon as someone has looked at it.
    await page.goto('/library.html');
    await expect(page.locator('.deck-card').first()).toBeVisible();
    await page.context().setOffline(true);
    for (const [address, sight] of Object.entries(SIGHTS)) {
        await page.goto(address);
        await expect(page.locator(sight).first()).toBeVisible();
    }
    const vendorFiles = await page.evaluate(async () => {
        const files = await Promise.all(
            [
                'vendor/jszip-3.10.1.min.js',
                'vendor/qrcode-1.0.0.min.js',
                'vendor/marked-16.3.0.umd.min.js',
                'vendor/purify-3.5.2.min.js',
                'vendor/highlight-11.12.0.min.js',
            ].map((file) => fetch(file))
        );
        return files.map(({ ok }) => ok);
    });
    expect(vendorFiles).toEqual([true, true, true, true, true]);
});

const cacheNames = (page: Page): Promise<string[]> => page.evaluate(() => globalThis.caches.keys());

test('a new service worker clears its own old caches, not those of other projects', async ({
    device,
}) => {
    const page = await device('offline', LIKE_ONLINE);
    await page.goto('/library.html');
    await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.unregister();
        await globalThis.caches.open('anderes-projekt-v1');
        await globalThis.caches.open('flashcards-v1');
        await navigator.serviceWorker.register('./sw.js');
    });
    await expect
        .poll(() => cacheNames(page))
        .toEqual(expect.not.arrayContaining(['flashcards-v1']));
    expect(await cacheNames(page)).toContain('anderes-projekt-v1');
});

test('a library import shows up as imported and stays selected after a reload', async ({
    device,
}) => {
    const page = await device('cards', LIKE_ONLINE);
    // Nothing saved yet: the library offers no way "back" to an empty study app.
    await page.goto('/library.html');
    await expect(page.locator('.deck-card').first()).toBeVisible();
    await expect(page.locator('#my-decks-link')).toBeHidden();

    await page.goto('/cards.html?import=beispiel-allgemeinwissen');
    const toast = page.locator('#toast-region .message-popup');
    await expect(toast).toContainText('importiert');
    await expect(toast).toHaveClass(/show/);
    await expect(page.locator('#toast-region')).toHaveCSS('position', 'fixed');

    const start = page.locator('#start-selected-decks');
    await expect(start).toBeEnabled();
    await expect(start).toHaveText(/^\d+ Karten lernen$/);
    const label = await start.innerText();

    // Returning later: the remembered selection makes "start" one tap away.
    await page.reload();
    await expect(start).toBeEnabled();
    await expect(start).toHaveText(label);

    // The library matches imports by id (the study app keys them by file name).
    await page.goto('/library.html');
    await expect(page.locator('#my-decks-link')).toBeVisible();
    const deckCard = page.locator('.deck-card', { hasText: 'Allgemeinwissen' });
    await expect(deckCard.locator('.status-pill')).toHaveText('geladen');

    // Deleting the deck in the study app clears that badge again.
    await page.goto('/cards.html');
    // The only deck is open already: its topics and tools are in sight.
    await expect(page.locator('.topic-toggle', { hasText: 'Allgemeinwissen' })).toHaveAttribute(
        'aria-expanded',
        'true'
    );
    await page.getByRole('button', { name: /Deck löschen/ }).click();
    await page.click('.ui-modal-confirm');
    await page.goto('/library.html');
    await expect(deckCard).toBeVisible();
    await expect(page.locator('.status-pill')).toHaveCount(0);
});

test('a preview shows the cards, saves nothing, and leads back to the library', async ({
    device,
}) => {
    const page = await device('cards', LIKE_ONLINE);
    await page.goto('/cards.html?preview=beispiel-allgemeinwissen');
    await expect(page.locator('#book-view-title')).toHaveText(/^Vorschau — .*Allgemeinwissen/);
    await expect(page.locator('.book-card').first()).toBeVisible();
    await expect(page.locator('#back-link')).toHaveAttribute(
        'href',
        'library.html?deck=beispiel-allgemeinwissen'
    );
    expect(await page.evaluate(() => localStorage.getItem('flashcardDecks'))).toBeNull();

    await page.click('#book-view-import');
    await expect(page.locator('#start-selected-decks')).toBeEnabled();
    await expect(page).toHaveURL(/\/cards\.html$/);
});

test('library filters: the keyboard stays on the box, opened groups stay open', async ({
    device,
}) => {
    const page = await device('library', LIKE_ONLINE);
    await page.goto('/library.html');
    await page.click('#facets-toggle');
    const topics = page.locator('.facet-group', { hasText: 'Themen' });
    await topics.locator('summary').click();
    const box = page.locator('.facet-option input').first();
    await box.focus();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    await expect(box).toBeFocused();
    await expect(topics).toHaveAttribute('open', '');

    await page.locator('.deck-card-link').first().click();
    await expect(page).toHaveTitle(/ – Lernkarten-Bibliothek$/);
    await page.goBack();
    await expect(page).toHaveTitle('Lernkarten-Bibliothek');
});
