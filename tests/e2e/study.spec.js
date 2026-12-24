'use strict';

/**
 * Start page, library and solo study (index / library / cards) with the real
 * Content-Security-Policy enforced: everything must load from this site, a
 * crafted backup must not run script, undo must not double-log a session.
 */

const fs = require('node:fs');
const { test, expect } = require('./fixtures');

const STATIC = { enforceCsp: true, serviceWorkers: 'allow' };

test('start page and library load everything from this site', async ({ device, baseURL }) => {
    const page = await device('site', STATIC);
    const external = [];
    page.on('request', (r) => {
        if (!r.url().startsWith(baseURL) && !r.url().startsWith('data:')) external.push(r.url());
    });

    await page.goto('/index.html');
    const icons = page.locator('.door-art svg');
    await expect(icons).toHaveCount(2);
    for (const box of await icons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()))) {
        expect(box.width).toBeGreaterThan(10);
    }
    await expect(page.locator('a[href="datenschutz.html"]')).toHaveCount(1);

    await page.goto('/library.html');
    await page.waitForFunction(
        () => globalThis.marked !== undefined && globalThis.DOMPurify !== undefined
    );
    expect(external, 'no request may leave the site').toEqual([]);
});

test('a crafted backup cannot run script and malformed entries are dropped', async ({
    device,
}, testInfo) => {
    const backup = {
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
    };
    const file = testInfo.outputPath('hostile-backup.json');
    fs.writeFileSync(file, JSON.stringify(backup));

    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', file);
    await page.click('.ui-modal-confirm');
    await page.click('#open-progress');
    // Rendering the trend and the session log is where the payloads would fire
    // (an alert fails the test through the device fixture).
    await expect(page.locator('#progress-content .progress-trend-wrap')).toBeVisible();
    await expect(page.locator('#progress-content .session-row')).toHaveCount(1);

    const stored = await page.evaluate(() => ({
        trend: JSON.parse(localStorage.getItem('lernstandHistory')).length,
        cardsAnswered: JSON.parse(localStorage.getItem('sessionHistory'))[0].cardsAnswered,
        exam: localStorage.getItem('examDate'),
    }));
    expect(stored).toEqual({ trend: 2, cardsAnswered: 0, exam: null });
});

test('undo on the results screen does not log the session twice', async ({ device }, testInfo) => {
    const deck = testInfo.outputPath('one-card.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({ cards: [{ question: 'Wie viele Beine hat eine Spinne?', answer: '8' }] })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    const sessions = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('sessionHistory') || '[]').length);

    const finishCard = async () => {
        await page.fill('#user-answer-input', '8');
        await page.click('#show-answer');
        // Exact answers are graded automatically; the focused "next" button
        // must react to Enter natively.
        await expect(page.locator('#next-card')).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(page.locator('#feedback')).toBeVisible();
    };

    await page.setInputFiles('#file-input', deck);
    await finishCard();
    expect(await sessions()).toBe(1);

    await page.keyboard.press('Backspace'); // undo
    await expect(page.locator('#feedback')).toBeHidden();
    expect(await sessions()).toBe(0);

    await finishCard();
    expect(await sessions()).toBe(1);
});

test('the service worker precaches the self-hosted libraries', async ({ device }) => {
    const page = await device('offline', STATIC);
    await page.goto('/cards.html');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect
        .poll(() =>
            page.evaluate(async () => {
                // Whatever the current version is (sw.js bumps CACHE_NAME).
                const name = (await caches.keys()).find((k) => k.startsWith('flashcards-'));
                if (!name) return false;
                const cache = await caches.open(name);
                const wanted = [
                    'vendor/jszip-3.10.1.min.js',
                    'vendor/qrcode-1.0.0.min.js',
                    'vendor/marked-16.3.0.umd.min.js',
                    'vendor/purify-3.2.7.min.js',
                    'ws-client.js',
                    'ui-dialog.js',
                ];
                const hits = await Promise.all(wanted.map((u) => cache.match(u)));
                return hits.every(Boolean);
            })
        )
        .toBe(true);
});

test('a new service worker clears its own old caches, not those of other projects', async ({
    device,
}) => {
    const page = await device('offline', STATIC);
    await page.goto('/library.html');
    await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.unregister();
        await caches.open('anderes-projekt-v1');
        await caches.open('flashcards-v1');
        await navigator.serviceWorker.register('./sw.js');
    });
    await expect
        .poll(() => page.evaluate(() => caches.keys()))
        .toEqual(expect.not.arrayContaining(['flashcards-v1']));
    expect(await page.evaluate(() => caches.keys())).toContain('anderes-projekt-v1');
});

test('a library import shows up as imported and stays selected after a reload', async ({
    device,
}) => {
    const page = await device('cards', STATIC);
    // Nothing saved yet: the library offers no way "back" to an empty study app.
    await page.goto('/library.html');
    await expect(page.locator('.deck-card').first()).toBeVisible();
    await expect(page.locator('#my-decks-link')).toBeHidden();

    await page.goto('/cards.html?import=beispiel-allgemeinwissen');
    // The confirmation is a real, visible toast (it used to be unstyled text
    // appended below the page).
    const toast = page.locator('#toast-region .message-popup');
    await expect(toast).toContainText('importiert');
    await expect(toast).toHaveClass(/show/);
    await expect(page.locator('#toast-region')).toHaveCSS('position', 'fixed');

    const start = page.locator('#start-selected-decks');
    await expect(start).toBeEnabled();
    await expect(start).toHaveText(/^\d+ Karten lernen$/);
    const label = await start.textContent();

    // Returning later: the remembered selection makes "start" one tap away.
    await page.reload();
    await expect(start).toBeEnabled();
    await expect(start).toHaveText(label);

    // The library matches imports by id (the study app keys them by file name).
    await page.goto('/library.html');
    await expect(page.locator('#my-decks-link')).toBeVisible();
    await expect(
        page.locator('.deck-card', { hasText: 'Allgemeinwissen' }).locator('.status-pill')
    ).toHaveText('geladen');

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
    await expect(page.locator('.deck-card', { hasText: 'Allgemeinwissen' })).toBeVisible();
    await expect(page.locator('.status-pill')).toHaveCount(0);
});

test('library filters: the keyboard stays on the box, opened groups stay open', async ({
    device,
}) => {
    const page = await device('library', STATIC);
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

test('matching: a used statement leaves its column, a reusable term stays', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('one-matching.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Ordne die Adresstypen ihren Eigenschaften zu.',
                    pairs: [
                        { left: 'MAC', right: '48 Bit' },
                        { left: 'MAC', right: 'OUI + Gerät' },
                        { left: 'IPv4', right: '32 Bit' },
                    ],
                },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);

    const tile = (col, text) =>
        page.locator(`#matching-${col}-col .matching-item`, {
            hasText: new RegExp(`^${text}$`),
        });
    await expect(page.locator('.matching-multi-hint')).toHaveText(
        'Hinweis: Einige Begriffe können mehrfach vergeben werden.'
    );

    // Every statement belongs to exactly one term: once paired, it's gone.
    await tile('left', 'IPv4').click();
    await tile('right', '32 Bit').click();
    await expect(tile('right', '32 Bit')).toHaveCount(0);
    // Terms stay, so the column doesn't reveal which one takes more partners.
    await expect(tile('left', 'IPv4')).toHaveCount(1);
    await tile('left', 'MAC').click();
    await tile('right', '48 Bit').click();
    await expect(tile('right', '48 Bit')).toHaveCount(0);
    await expect(tile('left', 'MAC')).toHaveCount(1);
    await expect(page.locator('#matching-progress')).toHaveText('2 von 3 Zuordnungen');

    // All statements placed: nothing left to pair, so the columns go.
    await tile('left', 'MAC').click();
    await tile('right', String.raw`OUI \+ Gerät`).click();
    await expect(page.locator('.matching-unpaired-section')).toBeHidden();

    // Unlinking puts the statement back (and with it the columns).
    await page.locator('.matching-unlink-btn[aria-label*="32 Bit"]').click();
    await expect(tile('right', '32 Bit')).toHaveCount(1);
    await expect(page.locator('.matching-unpaired-section')).toBeVisible();
});

/**
 * @param {import('@playwright/test').Locator} locator
 * @returns {Promise<number>} its place in the layout, also while the card turns
 */
function top(locator) {
    return locator.evaluate((el) => el.offsetTop);
}

test('multiple choice: tapping the option text toggles it exactly once', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('one-mc.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Welche sind Primzahlen?',
                    options: ['2', '4', '7'],
                    correct: [0, 2],
                    explanations: { 1: 'Falsch: 4 = 2×2', 2: '7 ist nur durch 1 und 7 teilbar.' },
                },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);

    const option = (text) =>
        page.locator('#options-container .option-item', {
            has: page.locator('.option-text', { hasText: new RegExp(`^${text}$`) }),
        });
    for (const text of ['2', '4']) {
        await option(text).locator('.option-text').click();
        await expect(option(text)).toHaveAttribute('aria-checked', 'true');
    }
    await option('4').locator('.option-text').click();
    await expect(option('4')).toHaveAttribute('aria-checked', 'false');

    await page.click('#show-answer');
    // Outcome in words; the explanations are opt-in behind one toggle.
    await expect(page.locator('#answer-verdict')).toContainText('Teilweise richtig');
    await expect(page.locator('#answer-verdict')).toContainText('1 von 2 richtig ausgewählt');
    const back = page.locator('#options-container-back');
    await expect(back.locator('.mc-missed .option-status')).toHaveText('auch richtig');
    const explanation = back.locator('.mc-missed .option-explanation');
    const toggle = page.locator('#mc-explanations-toggle');
    await expect(explanation).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // It acts on the options, so it stands above them and stays where it is.
    const place = await top(toggle);
    expect(place).toBeLessThan(await top(back));
    await toggle.click();
    expect(await top(toggle)).toBe(place);
    await expect(explanation).toHaveText('7 ist nur durch 1 und 7 teilbar.');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toContainText('ausblenden');
    // The key opens and closes all of them, a click only the one clicked on.
    const open = back.locator('.option-explanation:visible');
    await expect(open).toHaveCount(2);
    await page.keyboard.press('e');
    await expect(open).toHaveCount(0);
    await back.locator('.option-item').filter({ hasText: '2×2' }).click();
    await expect(open).toHaveText(['4 = 2×2']);
    await page.keyboard.press('e');
    await expect(open).toHaveCount(2);
    // Facts, no grading: the words are the same for every own choice.
    await expect(back.locator('.mc-correct-selected .option-status')).toHaveText('deine Wahl');
});

test('an extra tick shows in the count: only a perfect answer is full', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('gas-giants.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Welche Planeten sind Gasriesen?',
                    options: ['Merkur', 'Jupiter', 'Mars', 'Saturn', 'Erde'],
                    correct: [1, 3],
                },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    for (const planet of ['Jupiter', 'Saturn', 'Mars']) {
        await page.locator('#options-container .option-item', { hasText: planet }).click();
    }
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toContainText('Teilweise richtig');
    await expect(page.locator('.answer-verdict-detail')).toHaveText('2 von 3 richtig ausgewählt');
    await expect(page.getByRole('img', { name: 'Nicht richtig' })).toHaveCount(1);
    await expect(page.locator('#answer-verdict')).not.toContainText('2 von 2');
});

test('a mistake that is put right: the magnifier gets its tick, then it is a plain "Richtig"', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('one-mistake.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [{ question: 'Was ist 1 Byte?', options: ['8 Bit', '4 Bit'], correct: [0] }],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    const verdict = page.locator('#answer-verdict');
    const answer = async (text) => {
        await page.locator('#options-container .option-item', { hasText: text }).click();
        await page.click('#show-answer');
    };

    await answer('4 Bit');
    await expect(verdict).toHaveText('Noch nicht richtig');
    await expect(verdict.locator('.solved-mark')).toHaveCount(0);
    await page.click('#next-card');
    await page.click('#restart-btn');

    await answer('8 Bit');
    await expect(verdict).toHaveText('Fehler behoben!');
    await expect(verdict.locator('.solved-mark.draw')).toBeVisible();
    await page.click('#next-card');
    await page.click('#restart-btn');

    await answer('8 Bit');
    await expect(verdict).toHaveText('Richtig');
    await expect(verdict.locator('.solved-mark')).toHaveCount(0);
});

test('the card fills the window: no clipped answers, the main button never moves', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('long-and-short.json');
    const code = Array.from({ length: 15 }, (_, i) => `print(${i})`).join('\n');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Welche Programme geben den Text mithilfe einer Variablen aus?',
                    code,
                    codeLanguage: 'python',
                    options: ['Programm A', 'Programm B', 'Programm C', 'Programm D'],
                    correct: [2, 3],
                },
                { question: 'Was ist 1 + 1?', options: ['2', '3'], correct: [0] },
                ...[1, 2].map((n) => ({
                    question: `Welche ${n} Wörter stehen in der Liste?`,
                    options: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta'],
                    correct: [0, n],
                })),
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    await expect(page.locator('#show-answer')).toBeVisible();

    const clipped = (side) =>
        page
            .locator(`.card-${side} .card-content`)
            .evaluate((el) => el.scrollHeight - el.clientHeight > 1);
    const bottom = async (button) => {
        const box = await page.locator(button).boundingBox();
        return Math.round(box.y + box.height);
    };
    for (const height of [960, 660]) {
        await page.setViewportSize({ width: 1400, height });
        await expect.poll(() => bottom('#show-answer')).toBeGreaterThan(height - 30);
        await expect.poll(() => clipped('front')).toBe(false);
    }
    const place = await bottom('#show-answer');
    for (let n = 1; n <= 4; n++) {
        await expect(page.locator('#cards-position')).toHaveText(String(n));
        // The card before was turned and had more height than this side gets.
        await expect.poll(() => clipped('front')).toBe(false);
        expect(await bottom('#show-answer')).toBe(place);
        await page.click('#show-answer');
        await expect(page.locator('#next-card')).toBeVisible();
        expect(await bottom('#next-card')).toBe(place);
        await page.click('#next-card');
    }
    await expect(page.locator('#feedback')).toBeVisible();
});

test('multiple choice: options can be programs', async ({ device }, testInfo) => {
    const deck = testInfo.outputPath('programs.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Welches Programm gibt 1 aus?',
                    codeLanguage: 'python',
                    options: [
                        '```\nif True:\n    print(1)\n```',
                        '```\nx = "<b>1</b>"\n```',
                        'Keines, `print` fehlt',
                    ],
                    correct: [0],
                    explanations: { 2: 'Doch, `print(1)` steht da.' },
                },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);

    for (const side of ['#options-container', '#options-container-back']) {
        const option = (text) =>
            page.locator(`${side} .option-item`).filter({ hasText: text }).locator('.option-text');
        // Highlighted, with its line break, and never read as HTML.
        await expect(option('True').locator('.code-block .hljs-keyword')).toHaveText('if');
        expect(await option('True').locator('.code-block').textContent()).toBe(
            'if True:\n    print(1)'
        );
        expect(await option('x =').textContent()).toBe('x = "<b>1</b>"');
        await expect(option('Keines')).toHaveText('Keines, print fehlt');
        if (side !== '#options-container') {
            continue;
        }

        await option('True').click();
        await page.click('#show-answer');
    }
    await expect(page.locator('#answer-verdict')).toContainText('Richtig');
    await expect(page.locator('#options-container-back .explain-btn')).toHaveAttribute(
        'aria-label',
        'Erklärung zu Keines, print fehlt'
    );
});

/**
 * The number key shown on a matching tile.
 * @param page
 * @param col
 * @param text
 */
const tileKey = (page, col, text) =>
    page
        .locator(`#matching-${col}-col .matching-item`, { hasText: text })
        .evaluate((el) => el.dataset.key);

test('a round by keyboard: answers, confidence, rating, and the card box at the end', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('three-types.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Was ist 1 Byte?',
                    options: ['8 Bit', '4 Bit'],
                    correct: [0],
                    explanations: { 1: 'Falsch: 4 Bit sind ein Nibble.' },
                },
                {
                    question: 'Ordne zu.',
                    pairs: [
                        { left: 'Read', right: 'GET' },
                        { left: 'Create', right: 'POST' },
                    ],
                },
                { question: 'Wofür steht LAN?', answer: 'Local Area Network' },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);

    // The cards come shuffled, so each one is answered by what it is.
    for (let n = 1; n <= 3; n++) {
        await expect(page.locator('#cards-position')).toHaveText(String(n));
        const question = await page.locator('#question-text').textContent();
        if (question === 'Wofür steht LAN?') {
            await page.fill('#user-answer-input', 'ein lokales Netz');
            await page.keyboard.press('Enter');
            await expect(page.locator('#recall-rating')).toBeVisible();
            await page.keyboard.press('2'); // Schwer
            continue;
        }
        await page.keyboard.press('s');
        await expect(page.locator('.confidence-btn[data-confidence="3"]')).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        if (question === 'Ordne zu.') {
            for (const term of ['Read', 'Create']) {
                await page.keyboard.press(await tileKey(page, 'left', term));
                await page.keyboard.press(
                    await tileKey(page, 'right', term === 'Read' ? 'GET' : 'POST')
                );
            }
            await page.keyboard.press('Space');
            await expect(page.locator('.matching-result-pair.correct')).toHaveCount(2);
            await expect(page.locator('#answer-verdict')).toContainText('Richtig');
        } else {
            const wrong = page.locator('#options-container .option-item', { hasText: '4 Bit' });
            await page.keyboard.press((await wrong.locator('.key').textContent()).trim());
            await page.keyboard.press('Space');
            await expect(page.locator('#answer-verdict')).toContainText('Noch nicht richtig');
            const toggle = page.locator('#mc-explanations-toggle');
            await expect(toggle).toContainText('Erklärung');
            await page.keyboard.press('e');
            // The row already says it was wrong; the text does not repeat it.
            await expect(page.locator('.mc-incorrect-selected .option-explanation')).toHaveText(
                '4 Bit sind ein Nibble.'
            );
        }
        await page.locator('#next-card').focus();
        await page.keyboard.press('Space');
    }

    await expect(page.locator('#feedback')).toBeVisible();
    await expect(page.locator('#round-box')).toHaveAttribute(
        'aria-label',
        // Right once, checked by the app: "fast". It sits when it is right again.
        'Karteikasten mit 3 Karten: Üben 1, Wackelt 1, Fast 1, Sitzt 0'
    );
    await expect(page.locator('#round-lead')).toContainText('3 Karten geübt');
});

test('progress of a deleted deck is neither counted nor practised; titles, not file names', async ({
    device,
}, testInfo) => {
    const backup = {
        flashcardDecks: {
            'hauptstaedte-v2': {
                meta: { name: 'Hauptstädte' },
                cards: [{ question: 'Hauptstadt von Frankreich?', answer: 'Paris' }],
            },
        },
        spacedRepetitionData: {
            'hauptstaedte-v2|||Hauptstadt von Frankreich?': {
                step: 0,
                history: [0],
                nextReview: '2026-01-01T00:00:00Z',
            },
            // Left behind by a deck that was deleted since.
            'alt-deck|||Eine Frage, die es nicht mehr gibt?': {
                step: 0,
                history: [0],
                nextReview: '2026-01-01T00:00:00Z',
            },
        },
    };
    const file = testInfo.outputPath('orphan-backup.json');
    fs.writeFileSync(file, JSON.stringify(backup));

    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', file);
    await page.click('.ui-modal-confirm');
    await expect(page.locator('#menu-summary')).toContainText('0 von 1 Karten sitzen');

    await test.step('the stage list notes the orphan but only practises real cards', async () => {
        await page.click('#open-progress');
        await page.click('.hub-tab[data-tab="manage"]');
        await expect(page.locator('.sr-bucket-count')).toHaveText('1 Karte, 1 nicht mehr im Deck');
        await page.locator('.sr-bucket-checkbox').check();
        await expect(page.locator('#start-selected-buckets')).toHaveText('1 Karte üben');
        await page.click('#start-selected-buckets');
        await expect(page.locator('#question-text')).toHaveText('Hauptstadt von Frankreich?');
        await expect(page.locator('#cards-total')).toHaveText('1');
    });

    await test.step('Lesemodus is titled with the deck name, not its file name', async () => {
        await page.goto('/cards.html');
        await page.locator('.topic-checkbox').check();
        await page.click('#read-mode-btn');
        await expect(page.locator('#book-view-title')).toHaveText('Lesemodus — Hauptstädte');
        // One topic: the heading names it, no "Quelle" line per card.
        await expect(page.locator('.book-card-source')).toHaveCount(0);
    });
});

const SUMS = [1, 2, 3].map((n) => ({
    question: `Was ist ${n} + 1?`,
    options: [String(n + 1), 'weiß nicht'],
    correct: [0],
}));

/**
 * Tick the sum, look at the answer, go on.
 * @param {import('@playwright/test').Page} page
 */
async function solveSum(page) {
    await page
        .locator('#options-container .option-item', {
            has: page.locator('.option-text', { hasText: /^\d+$/ }),
        })
        .click();
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toHaveText('Richtig');
    await page.click('#next-card');
}

test('a round that is left early counts for the cards played, undo takes them back', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('sums.json');
    fs.writeFileSync(deck, JSON.stringify({ cards: SUMS }));
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    const journals = () =>
        page.evaluate(() =>
            ['sessionHistory', 'lernstandHistory'].map((key) =>
                JSON.parse(localStorage.getItem(key) || '[]')
            )
        );

    const position = page.locator('#cards-position');
    await solveSum(page);
    await expect(position).toHaveText('2');
    await solveSum(page);
    await expect(position).toHaveText('3');
    let [sessions, trend] = await journals();
    expect(sessions.map((s) => s.cardsAnswered)).toEqual([2]);
    expect(trend.map((t) => t.attempted)).toEqual([2]);

    await page.keyboard.press('Backspace');
    await expect(position).toHaveText('2');
    [sessions, trend] = await journals();
    expect(sessions.map((s) => s.cardsAnswered)).toEqual([1]);
    expect(trend.map((t) => t.attempted)).toEqual([1]);

    // Away in the middle of the round, without any button of the app.
    await page.goto('/index.html');
    await page.goto('/cards.html');
    // Right once is not "sitzt" yet, and nothing is said about a time.
    await expect(page.locator('#menu-summary')).toContainText('0 von 3 Karten sitzen');
    await page.click('#open-progress');
    await expect(page.locator('#progress-content .session-row')).toHaveCount(1);
    await expect(page.locator('#progress-content .session-meta')).toContainText('1 Karte, 100 %');
    await page.click('.hub-tab[data-tab="manage"]');
    await expect(page.locator('.sr-bucket-title')).toHaveText(['Fast']);
    await expect(page.locator('#progress-view')).not.toContainText(/fällig|Stufe|Min\b|Std/);

    // A new round is a new entry.
    await page.locator('.sr-bucket-checkbox').check();
    await page.click('#start-selected-buckets');
    await solveSum(page);
    await expect(page.locator('#feedback')).toBeVisible();
    [sessions] = await journals();
    expect(sessions).toHaveLength(2);
    await expect(page.locator('#round-lead')).toContainText('Diese Karte sitzt');
});

test('an update that rewords a question keeps its progress', async ({ device }, testInfo) => {
    const deck = testInfo.outputPath('farben.json');
    const write = (question) =>
        fs.writeFileSync(deck, JSON.stringify({ cards: [{ question, answer: 'Rot' }] }));
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    write('Nennen Sie eine Farbe.');
    await page.setInputFiles('#file-input', deck);
    await page.fill('#user-answer-input', 'Rot');
    await page.click('#show-answer');
    await expect(page.locator('#next-card')).toBeVisible();

    await page.goto('/cards.html');
    write('Nenne eine Farbe.');
    await page.setInputFiles('#file-input', deck);
    await expect(page.locator('#question-text')).toHaveText('Nenne eine Farbe.');
    const keys = await page.evaluate(() =>
        Object.keys(JSON.parse(localStorage.getItem('spacedRepetitionData')))
    );
    expect(keys).toEqual(['farben|||Nenne eine Farbe.']);
});

test('the theme button: automatisch, hell, dunkel, also while learning on a phone', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('sums.json');
    fs.writeFileSync(deck, JSON.stringify({ cards: SUMS }));
    const page = await device('cards', STATIC);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    await expect(page.locator('#show-answer')).toBeVisible();

    const button = page.locator('.theme-toggle');
    const html = page.locator('html');
    const expectTheme = async (choice, theme) => {
        await expect(button).toHaveAttribute('title', `Farbschema: ${choice}`);
        await expect(html).toHaveAttribute('data-theme', theme);
    };
    await expect(button).toBeVisible();
    await expectTheme('automatisch', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expectTheme('automatisch', 'light');
    await button.click();
    await expectTheme('hell', 'light');
    await button.click();
    await expectTheme('dunkel', 'dark');
    await page.reload();
    await expectTheme('dunkel', 'dark');
    await button.click();
    await expectTheme('automatisch', 'light');
});

test('"Karten verwalten": a second round shows its cards too', async ({ device }, testInfo) => {
    const deck = testInfo.outputPath('one-card.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [{ question: 'Was ist 1 Byte?', options: ['8 Bit', '4 Bit'], correct: [0] }],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    const option = page.locator('#options-container .option-item', { hasText: '4 Bit' });
    const answer = async () => {
        await option.click();
        await page.click('#show-answer');
        await page.click('#next-card');
        await expect(page.locator('#feedback')).toBeVisible();
    };
    await answer();
    await page.click('#feedback-progress-btn');
    await page.locator('.hub-tab[data-tab="manage"]').click();
    for (const round of [1, 2]) {
        await test.step(`round ${round}`, async () => {
            await page.click('#select-all-buckets');
            await page.click('#start-selected-buckets');
            await answer();
            await page.click('#return-to-sr-btn');
        });
    }
});

test('undo on a turned card that is not rated yet leaves the card before alone', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('two-texts.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                { question: 'Erste?', answer: 'a' },
                { question: 'Zweite?', answer: 'b' },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    await page.click('#show-answer');
    await page.locator('.recall-rating-btn').last().click();
    await expect(page.locator('#cards-position')).toHaveText('2');
    const second = await page.locator('#question-text').textContent();

    await page.click('#show-answer');
    await page.click('#undo-btn');
    await expect(page.locator('#flip-card')).not.toHaveClass(/flipped/);
    await expect(page.locator('#question-text')).toHaveText(second);
    await expect(page.locator('#cards-position')).toHaveText('2');
    // Once more from the question: now it is the answer before.
    await page.locator('#user-answer-input').blur();
    await page.keyboard.press('Backspace');
    await expect(page.locator('#cards-position')).toHaveText('1');
});

test('a second tab does not overwrite what the first one has learned', async ({
    device,
}, testInfo) => {
    const file = (name, question) => {
        const p = testInfo.outputPath(name);
        fs.writeFileSync(
            p,
            JSON.stringify({ cards: [{ question, options: ['ja', 'nein'], correct: [0] }] })
        );
        return p;
    };
    const answer = async (page) => {
        await page.locator('#options-container .option-item', { hasText: 'ja' }).click();
        await page.click('#show-answer');
        await expect(page.locator('#answer-verdict')).toBeVisible();
    };
    const old = await device('cards', STATIC);
    await old.goto('/cards.html');
    await old.setInputFiles('#file-input', file('alt.json', 'Alt?'));

    const recent = await old.context().newPage();
    await recent.goto('/cards.html');
    await recent.setInputFiles('#file-input', file('neu.json', 'Neu?'));
    await answer(recent);
    await answer(old);

    const stored = await old.evaluate(() => ({
        decks: Object.keys(JSON.parse(localStorage.getItem('flashcardDecks'))).toSorted(),
        progress: Object.keys(JSON.parse(localStorage.getItem('spacedRepetitionData'))).toSorted(),
        rounds: JSON.parse(localStorage.getItem('sessionHistory')).length,
    }));
    expect(stored).toEqual({
        decks: ['alt', 'neu'],
        progress: ['alt|||Alt?', 'neu|||Neu?'],
        rounds: 2,
    });
});

test('a deck with a broken card still loads, and the author is told', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('handwritten.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [null, { question: 'Baujahr?', answer: 1984, categories: [2024] }],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    await expect(page.getByText('1 Karte ausgelassen')).toBeVisible();
    await page.fill('#user-answer-input', '1984');
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toHaveText('Richtig');
    await page.goto('/cards.html');
    await expect(page.locator('#saved-decks')).toContainText('handwritten');
});

test('the explanation of a matching card is there after the answer', async ({
    device,
}, testInfo) => {
    const deck = testInfo.outputPath('matching.json');
    fs.writeFileSync(
        deck,
        JSON.stringify({
            cards: [
                {
                    question: 'Welche Stadt gehört zu welchem Land?',
                    pairs: [
                        { left: 'Italien', right: 'Rom' },
                        { left: 'Spanien', right: 'Madrid' },
                    ],
                    explanation: 'Beide sind Hauptstädte.',
                },
            ],
        })
    );
    const page = await device('cards', STATIC);
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', deck);
    await page.click('#show-answer');
    await page.locator('#text-explanation-container summary').click();
    await expect(page.locator('#text-explanation-content')).toHaveText('Beide sind Hauptstädte.');
});
