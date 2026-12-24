/** Rounds in the study app: by keyboard, left early, undone, and in two tabs. */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { answerChoice, chooseFile, openDeck, openManageTab, option, stored } from './study-app.ts';

const SUMS = [1, 2, 3].map((number) => ({
    question: `Was ist ${number} + 1?`,
    options: [String(number + 1), 'weiß nicht'],
    correct: [0],
}));

/** The number of cards in each round of the journal. */
async function sessions(page: Page): Promise<unknown[]> {
    const journal = await stored(page, 'sessionHistory');
    return Array.isArray(journal)
        ? journal.map(({ cardsAnswered }: { cardsAnswered: number }) => cardsAnswered)
        : [];
}

/** The number of practised cards in each snapshot. */
async function trend(page: Page): Promise<unknown[]> {
    const journal = await stored(page, 'lernstandHistory');
    return Array.isArray(journal)
        ? journal.map(({ attempted }: { attempted: number }) => attempted)
        : [];
}

/** Ticks the sum, looks at the answer, goes on. */
async function solveSum(page: Page): Promise<void> {
    await answerChoice(page, /^\d+$/);
    await expect(page.locator('#answer-verdict')).toHaveText('Richtig');
    await page.click('#next-card');
}

test('undo on the results screen does not log the session twice', async ({ device }) => {
    const page = await openDeck(device, [
        { question: 'Wie viele Beine hat eine Spinne?', answer: '8' },
    ]);
    const finishCard = async (): Promise<void> => {
        await page.fill('#user-answer-input', '8');
        await page.click('#show-answer');
        // Exact answers are graded automatically; the focused "next" button
        // must react to Enter natively.
        await expect(page.locator('#next-card')).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(page.locator('#feedback')).toBeVisible();
    };
    await finishCard();
    expect(await sessions(page)).toEqual([1]);

    await page.keyboard.press('Backspace'); // undo
    await expect(page.locator('#feedback')).toBeHidden();
    expect(await sessions(page)).toEqual([]);

    await finishCard();
    expect(await sessions(page)).toEqual([1]);
});

test('who answers while the card is landing is not sent back to the answer field', async ({
    device,
}) => {
    const page = await openDeck(device, [
        { question: 'Wie viele Beine hat eine Spinne?', answer: '8' },
    ]);
    await page.fill('#user-answer-input', '8');
    await page.click('#show-answer');
    await expect(page.locator('#next-card')).toBeFocused();

    // Undo brings the card back, and the answer is there just before it lands.
    // The field then took the focus from "Weiter": Enter did nothing, and a
    // phone opened its keyboard above the result.
    const card = page.locator('#flip-card');
    await card.evaluate(async (element) => {
        const { document } = globalThis;
        document.querySelector<HTMLElement>('#undo-btn')?.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const field = document.querySelector<HTMLInputElement>('#user-answer-input');
        if (field) field.value = '8';
        document.querySelector<HTMLElement>('#show-answer')?.click();
        element.dispatchEvent(new AnimationEvent('animationend'));
    });
    await expect(card).toHaveClass(/flipped/);
    expect(await page.evaluate(() => globalThis.document.activeElement?.id)).toBe('next-card');
});

/** The number key shown on a matching tile. */
async function tileKey(page: Page, side: 'left' | 'right', text: string): Promise<string> {
    const tile = page.locator(`#matching-${side}-col .matching-item`, { hasText: text });
    return (await tile.getAttribute('data-key')) ?? '';
}

async function answerMatchingByKeyboard(page: Page): Promise<void> {
    for (const [term, partner] of [
        ['Read', 'GET'],
        ['Create', 'POST'],
    ] as const) {
        await page.keyboard.press(await tileKey(page, 'left', term));
        await page.keyboard.press(await tileKey(page, 'right', partner));
    }
    await page.keyboard.press('Space');
    await expect(page.locator('.matching-result-pair.correct')).toHaveCount(2);
    await expect(page.locator('#answer-verdict')).toContainText('Richtig');
}

async function answerChoiceWrongByKeyboard(page: Page): Promise<void> {
    const key = await option(page, '4 Bit').locator('.key').innerText();
    await page.keyboard.press(key.trim());
    await page.keyboard.press('Space');
    await expect(page.locator('#answer-verdict')).toContainText('Noch nicht richtig');
    await expect(page.locator('#mc-explanations-toggle')).toContainText('Erklärung');
    await page.keyboard.press('e');
    // The row already says it was wrong; the text does not repeat it.
    await expect(page.locator('.mc-incorrect-selected .option-explanation')).toHaveText(
        '4 Bit sind ein Nibble.'
    );
}

test('a round by keyboard: answers, confidence, rating, and the card box at the end', async ({
    device,
}) => {
    const page = await openDeck(device, [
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
    ]);
    // The cards come shuffled, so each one is answered by what it is.
    for (const position of ['1', '2', '3']) {
        await expect(page.locator('#cards-position')).toHaveText(position);
        const question = await page.locator('#question-text').innerText();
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
        await (question === 'Ordne zu.'
            ? answerMatchingByKeyboard(page)
            : answerChoiceWrongByKeyboard(page));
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
    await page.locator('#round-details summary').click();
    await expect(page.locator('#feedback-calibration')).toContainText(
        'Bei „Sicher“ lagst du 1 von 2 Mal richtig.'
    );
});

test('a round that is left early counts for the cards played, undo takes them back', async ({
    device,
}) => {
    const page = await openDeck(device, SUMS);
    const position = page.locator('#cards-position');
    await solveSum(page);
    await expect(position).toHaveText('2');
    await solveSum(page);
    await expect(position).toHaveText('3');
    expect(await sessions(page)).toEqual([2]);
    expect(await trend(page)).toEqual([2]);

    await page.keyboard.press('Backspace');
    await expect(position).toHaveText('2');
    expect(await sessions(page)).toEqual([1]);
    expect(await trend(page)).toEqual([1]);

    // Away in the middle of the round, without any button of the app.
    await page.goto('/index.html');
    await page.goto('/cards.html');
    // Right once is not "sitzt" yet, and nothing is said about a time.
    await expect(page.locator('#menu-summary')).toContainText('0 von 3 Karten sitzen');
    await page.click('#open-progress');
    await expect(page.locator('#progress-content .session-row')).toHaveCount(1);
    await expect(page.locator('#progress-content .session-meta')).toContainText('1 Karte, 100 %');
    await openManageTab(page);
    await expect(page.locator('.sr-bucket-title')).toHaveText(['Fast']);
    await expect(page.locator('#progress-view')).not.toContainText(/fällig|Stufe|Min\b|Std/);

    // A new round is a new entry.
    await page.locator('.sr-bucket-checkbox').check();
    await page.click('#start-selected-buckets');
    await solveSum(page);
    await expect(page.locator('#feedback')).toBeVisible();
    expect(await sessions(page)).toEqual([1, 1]);
    await expect(page.locator('#round-lead')).toContainText('Diese Karte sitzt');
});

test('the weakest topic can be practised from the overview', async ({ device }) => {
    const page = await openDeck(
        device,
        [
            { question: 'Was ist 1 Byte?', options: ['8 Bit', '4 Bit'], correct: [0] },
            { question: 'Was ist 1 Nibble?', options: ['8 Bit', '4 Bit'], correct: [1] },
        ].map((card, index) => ({ ...card, categories: [`Thema ${index + 1}`] })),
        'einheiten.json'
    );
    for (const position of ['1', '2']) {
        await expect(page.locator('#cards-position')).toHaveText(position);
        await answerChoice(page, '8 Bit');
        await page.click('#next-card');
    }
    await page.click('#feedback-progress-btn');
    await expect(page.locator('.weakspot-row')).toHaveCount(2);
    await expect(page.locator('.weakspot-name').first()).toHaveText('Thema 2');
    await page.click('#study-weakest');
    await expect(page.locator('#app-title')).toHaveText('einheiten');
    await expect(page.locator('#cards-total')).toHaveText('2');
    // The one that went wrong comes first.
    await expect(page.locator('#question-text')).toHaveText('Was ist 1 Nibble?');
});

test('"Karten verwalten": a second round shows its cards too', async ({ device }) => {
    const page = await openDeck(device, [
        { question: 'Was ist 1 Byte?', options: ['8 Bit', '4 Bit'], correct: [0] },
    ]);
    const answer = async (): Promise<void> => {
        await answerChoice(page, '4 Bit');
        await page.click('#next-card');
        await expect(page.locator('#feedback')).toBeVisible();
    };
    await answer();
    await page.click('#feedback-progress-btn');
    await openManageTab(page);
    for (const round of [1, 2]) {
        await test.step(`round ${round}`, async () => {
            await page.click('#select-all-buckets');
            await page.click('#start-selected-buckets');
            await answer();
            await page.click('#return-to-sr-btn');
        });
    }
    // Filed by hand under another level.
    await page.click('.sr-bucket-toggle');
    await page.getByRole('button', { name: 'Verschieben' }).click();
    await page.fill('.ui-modal-input', '4');
    await page.click('.ui-modal-confirm');
    await expect(page.locator('.sr-bucket-title')).toHaveText(['Sitzt']);
});

test('undo on a turned card that is not rated yet leaves the card before alone', async ({
    device,
}) => {
    const page = await openDeck(device, [
        { question: 'Erste?', answer: 'a' },
        { question: 'Zweite?', answer: 'b' },
    ]);
    await page.click('#show-answer');
    await page.locator('.recall-rating-btn').last().click();
    await expect(page.locator('#cards-position')).toHaveText('2');
    const second = await page.locator('#question-text').innerText();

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

const yesOrNo = (question: string): unknown[] => [
    { question, options: ['ja', 'nein'], correct: [0] },
];

test('a second tab does not overwrite what the first one has learned', async ({ device }) => {
    const old = await openDeck(device, yesOrNo('Alt?'), 'alt.json');
    const recent = await old.context().newPage();
    await recent.goto('/cards.html');
    await chooseFile(recent, 'neu.json', { cards: yesOrNo('Neu?') });
    await answerChoice(recent, 'ja');
    await answerChoice(old, 'ja');

    expect(Object.keys(new Object(await stored(old, 'flashcardDecks'))).toSorted()).toEqual([
        'alt',
        'neu',
    ]);
    expect(Object.keys(new Object(await stored(old, 'spacedRepetitionData'))).toSorted()).toEqual([
        'alt|||Alt?',
        'neu|||Neu?',
    ]);
    expect(await sessions(old)).toEqual([1, 1]);
});

test('the theme button: automatisch, hell, dunkel, also while learning on a phone', async ({
    device,
}) => {
    const page = await openDeck(device, SUMS);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('#show-answer')).toBeVisible();

    const button = page.locator('.theme-toggle');
    const expectTheme = async (choice: string, theme: string): Promise<void> => {
        await expect(button).toHaveAttribute('title', `Farbschema: ${choice}`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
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
