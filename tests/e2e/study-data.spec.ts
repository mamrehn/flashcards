/** What the study app keeps on the device: backups, updates of a deck, exports. */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { chooseFile, openApp, openDeck, openManageTab, stored } from './study-app.ts';

async function restore(page: Page, backup: unknown): Promise<void> {
    await chooseFile(page, 'backup.json', backup);
    await page.click('.ui-modal-confirm');
}

test('a crafted backup cannot run script and malformed entries are dropped', async ({ device }) => {
    const page = await openApp(device);
    await restore(page, {
        flashcardDecks: {
            Hauptstaedte: {
                cards: [{ question: 'Hauptstadt von Deutschland?', answer: 'Berlin' }],
            },
        },
        spacedRepetitionData: {
            'Hauptstaedte|||Hauptstadt von Deutschland?': {
                step: 1,
                history: [1],
                nextReview: '2026-01-01T00:00:00Z',
            },
        },
        lernstandHistory: [
            { date: '2026-<img src=x onerror="alert(1)">', overallPercent: 99 },
            { date: '2026-09-01', overallPercent: 10, perDeck: { Hauptstaedte: 10 } },
            { date: '2026-09-02', overallPercent: 20, perDeck: { Hauptstaedte: 20 } },
        ],
        sessionHistory: [
            {
                endedAt: '2026-09-01T10:00:00Z',
                deckNames: ['Hauptstaedte'],
                cardsAnswered: '<img src=x onerror="alert(2)">',
                avgScore: 50,
            },
        ],
        examDate: '"><img src=x onerror="alert(3)">',
    });
    await page.click('#open-progress');
    // The trend and the session log are where the payloads would fire (an
    // alert fails the test through the device fixture).
    await expect(page.locator('#progress-content .progress-trend-wrap')).toBeVisible();
    await expect(page.locator('#progress-content .session-row')).toHaveCount(1);

    expect(await stored(page, 'lernstandHistory')).toHaveLength(2);
    expect(await stored(page, 'sessionHistory')).toMatchObject([{ cardsAnswered: 0 }]);
    expect(await page.evaluate(() => localStorage.getItem('examDate'))).toBeNull();
});

test('a backup brings everything back on another device', async ({ device }) => {
    const page = await openDeck(
        device,
        [{ question: 'Was ist 1 + 1?', answer: '2' }],
        'mathe.json'
    );
    await page.fill('#user-answer-input', '2');
    await page.click('#show-answer');
    await expect(page.locator('#next-card')).toBeVisible();
    await page.goto('/cards.html');
    await page.locator('.picker-footer summary').click();
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('#export-backup-btn'),
    ]);
    expect(download.suggestedFilename()).toMatch(/^lernkarten-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const backup: unknown = JSON.parse(await readFile(await download.path(), 'utf8'));

    const other = await openApp(device);
    await restore(other, backup);
    await expect(other.locator('#menu-summary')).toContainText('0 von 1 Karten sitzen');
    for (const key of ['flashcardDecks', 'spacedRepetitionData', 'sessionHistory']) {
        expect(await stored(other, key)).toEqual(await stored(page, key));
    }
});

test('progress of a deleted deck is neither counted nor practised; titles, not file names', async ({
    device,
}) => {
    const page = await openApp(device);
    const wrongOnce = { step: 0, history: [0], nextReview: '2026-01-01T00:00:00Z' };
    await restore(page, {
        flashcardDecks: {
            'hauptstaedte-v2': {
                meta: { name: 'Hauptstädte' },
                cards: [{ question: 'Hauptstadt von Frankreich?', answer: 'Paris' }],
            },
        },
        spacedRepetitionData: {
            'hauptstaedte-v2|||Hauptstadt von Frankreich?': wrongOnce,
            // Left behind by a deck that was deleted since.
            'alt-deck|||Eine Frage, die es nicht mehr gibt?': wrongOnce,
        },
    });
    await expect(page.locator('#menu-summary')).toContainText('0 von 1 Karten sitzen');

    await test.step('the list notes what is gone but only practises real cards', async () => {
        await page.click('#open-progress');
        await openManageTab(page);
        await expect(page.locator('.sr-bucket-count')).toHaveText('1 Karte, 1 nicht mehr im Deck');
        await page.locator('.sr-bucket-checkbox').check();
        await expect(page.locator('#start-selected-buckets')).toHaveText('1 Karte üben');
        await page.click('#start-selected-buckets');
        await expect(page.locator('#question-text')).toHaveText('Hauptstadt von Frankreich?');
        await expect(page.locator('#cards-total')).toHaveText('1');
    });

    await test.step('the reading view is titled with the deck name, not its file name', async () => {
        await page.goto('/cards.html');
        await page.locator('.topic-checkbox').check();
        await page.click('#read-mode-btn');
        await expect(page.locator('#book-view-title')).toHaveText('Lesemodus — Hauptstädte');
        // One topic: the heading names it, no "Quelle" line per card.
        await expect(page.locator('.book-card-source')).toHaveCount(0);
    });

    await test.step('cleaning up forgets what is gone', async () => {
        await page.goto('/cards.html');
        await page.click('#open-progress');
        await openManageTab(page);
        await page.click('#cleanup-orphans-btn');
        await page.click('.ui-modal-confirm');
        await expect(page.locator('.sr-bucket-count')).toHaveText('1 Karte');
    });
});

test('an update that rewords a question keeps its progress', async ({ device }) => {
    const page = await openDeck(
        device,
        [{ question: 'Nennen Sie eine Farbe.', answer: 'Rot' }],
        'farben.json'
    );
    await page.fill('#user-answer-input', 'Rot');
    await page.click('#show-answer');
    await expect(page.locator('#next-card')).toBeVisible();

    await page.goto('/cards.html');
    const reworded = { question: 'Nenne eine Farbe.', answer: 'Rot' };
    await chooseFile(page, 'farben.json', { cards: [reworded] });
    await expect(page.locator('#question-text')).toHaveText('Nenne eine Farbe.');
    expect(Object.keys(new Object(await stored(page, 'spacedRepetitionData')))).toEqual([
        'farben|||Nenne eine Farbe.',
    ]);
});

test('a full storage is reported, and the round goes on', async ({ device }) => {
    const page = await openDeck(device, [{ question: 'Was ist 1 + 1?', answer: '2' }]);
    await page.evaluate(() => {
        // Up to the last byte, so nothing more fits.
        for (let size = 1 << 20; size >= 1; size = Math.floor(size / 2)) {
            try {
                const filler = localStorage.getItem('filler') ?? '';
                while (filler.length < 1 << 24) {
                    localStorage.setItem(
                        'filler',
                        (localStorage.getItem('filler') ?? '') + 'x'.repeat(size)
                    );
                }
            } catch {
                // This piece is too big; try a smaller one.
            }
        }
    });
    await page.fill('#user-answer-input', '2');
    await page.click('#show-answer');
    await expect(page.getByText('Der Speicher ist voll.')).toBeVisible();
    await page.click('#next-card');
    await expect(page.locator('#feedback')).toBeVisible();
});

test('reading view: exports for Excel and Anki', async ({ device }) => {
    const page = await openDeck(
        device,
        [{ question: 'Ist 3 < 5?', answer: 'ja', categories: ['Zahlen'] }],
        'mathe.json'
    );
    await page.goto('/cards.html');
    await page.click('#read-mode-btn');
    await expect(page.locator('.book-card-question')).toHaveText('Ist 3 < 5?');
    const contentOf = async (button: string): Promise<string> => {
        const [download] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
        return readFile(await download.path(), 'utf8');
    };
    expect(await contentOf('#book-view-csv')).toContain(
        '"Ist 3 < 5?";"ja";"";"";"";"Zahlen";"mathe"'
    );
    expect(await contentOf('#book-view-anki')).toContain('Ist 3 &lt; 5?\tja\t\tZahlen deck::mathe');
});
