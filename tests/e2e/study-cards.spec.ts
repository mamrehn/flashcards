/** The types of cards in the study app, from the question to the explanation. */
import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { answerChoice, openDeck, option } from './study-app.ts';

/** Its place in the layout, also while the card turns. */
function topOf(locator: Locator): Promise<number> {
    return locator.evaluate((element) => (element instanceof HTMLElement ? element.offsetTop : -1));
}

test('matching: a used statement leaves its column, a reusable term stays', async ({ device }) => {
    const page = await openDeck(device, [
        {
            question: 'Ordne die Adresstypen ihren Eigenschaften zu.',
            pairs: [
                { left: 'MAC', right: '48 Bit' },
                { left: 'MAC', right: 'OUI + Gerät' },
                { left: 'IPv4', right: '32 Bit' },
            ],
        },
    ]);
    const tile = (side: 'left' | 'right', text: string): Locator =>
        page
            .locator(`#matching-${side}-col .matching-item`)
            .filter({ has: page.getByText(text, { exact: true }) })
            .or(page.locator(`#matching-${side}-col`).getByText(text, { exact: true }));
    await expect(page.locator('.matching-multi-hint')).toHaveText(
        'Hinweis: Einige Begriffe können mehrfach vergeben werden.'
    );

    // Every statement belongs to exactly one term: once paired, it's gone.
    await tile('left', 'IPv4').click();
    await expect(page.locator('#matching-progress')).toHaveText('Was passt zu „IPv4“?');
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
    await tile('right', 'OUI + Gerät').click();
    await expect(page.locator('.matching-unpaired-section')).toBeHidden();

    // Unlinking puts the statement back (and with it the columns).
    await page.locator('.matching-unlink-btn[aria-label*="32 Bit"]').click();
    await expect(tile('right', '32 Bit')).toHaveCount(1);
    await expect(page.locator('.matching-unpaired-section')).toBeVisible();
});

test('matching: a tile is dragged onto its partner', async ({ device }) => {
    const page = await openDeck(device, [
        {
            question: 'Welche Stadt gehört zu welchem Land?',
            pairs: [
                { left: 'Italien', right: 'Rom' },
                { left: 'Spanien', right: 'Madrid' },
            ],
        },
    ]);
    const tile = (text: string): Locator =>
        page.locator('.matching-unpaired-section .matching-item', { hasText: text });
    await tile('Rom').dragTo(tile('Italien'));
    await expect(page.locator('.matching-paired-group')).toHaveCount(1);
    await expect(page.locator('.matching-paired-group')).toContainText('Italien');
    await expect(page.locator('.matching-drag-ghost')).toHaveCount(0);
    await expect(tile('Rom')).toHaveCount(0);
    await expect(page.locator('#matching-progress')).toHaveText('1 von 2 Zuordnungen');

    // Dropped beside it, a tile goes back to its place.
    await tile('Madrid').dragTo(page.locator('#question-text'));
    await expect(page.locator('.matching-paired-group')).toHaveCount(1);
    await expect(tile('Madrid')).toHaveCount(1);
});

test('the explanation of a matching card is there after the answer', async ({ device }) => {
    const page = await openDeck(device, [
        {
            question: 'Welche Stadt gehört zu welchem Land?',
            pairs: [
                { left: 'Italien', right: 'Rom' },
                { left: 'Spanien', right: 'Madrid' },
            ],
            explanation: 'Beide sind Hauptstädte.',
        },
    ]);
    await page.click('#show-answer');
    await page.locator('#text-explanation-container summary').click();
    await expect(page.locator('#text-explanation-content')).toHaveText('Beide sind Hauptstädte.');
});

test('multiple choice: tapping the option text toggles it exactly once', async ({ device }) => {
    const page = await openDeck(device, [
        {
            question: 'Welche sind Primzahlen?',
            options: ['2', '4', '7'],
            correct: [0, 2],
            explanations: { 1: 'Falsch: 4 = 2×2', 2: '7 ist nur durch 1 und 7 teilbar.' },
        },
    ]);
    for (const text of ['2', '4']) {
        await option(page, text).locator('.option-text').click();
        await expect(option(page, text)).toHaveAttribute('aria-checked', 'true');
    }
    await option(page, '4').locator('.option-text').click();
    await expect(option(page, '4')).toHaveAttribute('aria-checked', 'false');

    await page.click('#show-answer');
    // Outcome in words; the explanations are opt-in behind one toggle.
    const verdict = page.locator('#answer-verdict');
    await expect(verdict).toContainText('Teilweise richtig');
    await expect(verdict).toContainText('1 von 2 richtig ausgewählt');
    const back = page.locator('#options-container-back');
    await expect(back.locator('.mc-missed .option-status')).toHaveText('auch richtig');
    const explanation = back.locator('.mc-missed .option-explanation');
    const toggle = page.locator('#mc-explanations-toggle');
    await expect(explanation).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // It acts on the options, so it stands above them and stays where it is.
    const place = await topOf(toggle);
    expect(place).toBeLessThan(await topOf(back));
    await toggle.click();
    expect(await topOf(toggle)).toBe(place);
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

test('an extra tick shows in the count: only a perfect answer is full', async ({ device }) => {
    const page = await openDeck(device, [
        {
            question: 'Welche Planeten sind Gasriesen?',
            options: ['Merkur', 'Jupiter', 'Mars', 'Saturn', 'Erde'],
            correct: [1, 3],
        },
    ]);
    for (const planet of ['Jupiter', 'Saturn', 'Mars']) await option(page, planet).click();
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toContainText('Teilweise richtig');
    await expect(page.locator('.answer-verdict-detail')).toHaveText('2 von 3 richtig ausgewählt');
    await expect(page.getByRole('img', { name: 'Nicht richtig' })).toHaveCount(1);
});

test('a mistake that is put right: the magnifier gets its tick, then it is a plain "Richtig"', async ({
    device,
}) => {
    const page = await openDeck(device, [
        { question: 'Was ist 1 Byte?', options: ['8 Bit', '4 Bit'], correct: [0] },
    ]);
    const verdict = page.locator('#answer-verdict');

    await answerChoice(page, '4 Bit');
    await expect(verdict).toHaveText('Noch nicht richtig');
    await expect(verdict.locator('.solved-mark')).toHaveCount(0);
    await page.click('#next-card');
    await page.click('#restart-btn');

    await answerChoice(page, '8 Bit');
    await expect(verdict).toHaveText('Fehler behoben!');
    await expect(verdict.locator('.solved-mark.draw')).toBeVisible();
    await page.click('#next-card');
    await page.click('#restart-btn');

    await answerChoice(page, '8 Bit');
    await expect(verdict).toHaveText('Richtig');
    await expect(verdict.locator('.solved-mark')).toHaveCount(0);
});

test('the card fills the window: no clipped answers, the main button never moves', async ({
    device,
}) => {
    const page = await openDeck(device, [
        {
            question: 'Welche Programme geben den Text mithilfe einer Variablen aus?',
            code: Array.from({ length: 15 }, (_, line) => `print(${line})`).join('\n'),
            codeLanguage: 'python',
            options: ['Programm A', 'Programm B', 'Programm C', 'Programm D'],
            correct: [2, 3],
        },
        { question: 'Was ist 1 + 1?', options: ['2', '3'], correct: [0] },
        ...[1, 2].map((number) => ({
            question: `Welche ${number} Wörter stehen in der Liste?`,
            options: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta'],
            correct: [0, number],
        })),
    ]);
    await expect(page.locator('#show-answer')).toBeVisible();

    const isFrontClipped = (): Promise<boolean> =>
        page
            .locator('.card-front .card-content')
            .evaluate((element) => element.scrollHeight - element.clientHeight > 1);
    const bottomOf = async (button: string): Promise<number> => {
        const box = await page.locator(button).boundingBox();
        return box ? Math.round(box.y + box.height) : 0;
    };
    for (const height of [960, 660]) {
        await page.setViewportSize({ width: 1400, height });
        await expect.poll(() => bottomOf('#show-answer')).toBeGreaterThan(height - 30);
        await expect.poll(isFrontClipped).toBe(false);
    }
    const place = await bottomOf('#show-answer');
    for (const position of ['1', '2', '3', '4']) {
        await expect(page.locator('#cards-position')).toHaveText(position);
        // The card before was turned and had more height than this side gets.
        await expect.poll(isFrontClipped).toBe(false);
        expect(await bottomOf('#show-answer')).toBe(place);
        await page.click('#show-answer');
        await expect(page.locator('#next-card')).toBeVisible();
        expect(await bottomOf('#next-card')).toBe(place);
        await page.click('#next-card');
    }
    await expect(page.locator('#feedback')).toBeVisible();
});

test('multiple choice: options can be programs', async ({ device }) => {
    const page = await openDeck(device, [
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
    ]);
    for (const side of ['#options-container', '#options-container-back']) {
        await test.step(side, async () => {
            const rows = page.locator(`${side} .option-item`);
            const text = (part: string): Locator =>
                rows.filter({ hasText: part }).locator('.option-text');
            // Highlighted, with its line break, and never read as HTML.
            await expect(text('True').locator('.code-block .hljs-keyword')).toHaveText('if');
            expect(await text('True').locator('.code-block').textContent()).toBe(
                'if True:\n    print(1)'
            );
            expect(await text('x =').textContent()).toBe('x = "<b>1</b>"');
            await expect(text('Keines')).toHaveText('Keines, print fehlt');
        });
        if (side === '#options-container') await answerChoice(page, 'True');
    }
    await expect(page.locator('#answer-verdict')).toContainText('Richtig');
    await expect(page.locator('#options-container-back .explain-btn')).toHaveAttribute(
        'aria-label',
        'Erklärung zu Keines, print fehlt'
    );
});

test('free text: a near miss is marked and rated by the student', async ({ device }) => {
    const page = await openDeck(device, [
        { question: 'Wofür steht LAN?', answer: 'Local Area Network', accept: ['Lokales Netz'] },
    ]);
    await page.fill('#user-answer-input', 'local network');
    await page.keyboard.press('Enter');
    await expect(page.locator('#recall-rating')).toBeVisible();
    await expect(page.locator('#answer-text mark')).toHaveText(['Local', 'Network']);
    await expect(page.locator('#user-answer-display')).toHaveText('local network');
    await page.click('#undo-btn');

    await page.fill('#user-answer-input', 'lokales netz.');
    await page.keyboard.press('Enter');
    await expect(page.locator('#answer-verdict')).toHaveText('Richtig');
    await expect(page.locator('#answer-text')).toHaveText('Local Area Network');
    await expect(page.locator('#user-answer-display')).toHaveText('lokales netz.');
});

test('picture cards: recognised first, then the name is typed', async ({ device }) => {
    const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const names = ['Ada Lovelace', 'Alan Turing', 'Grace Hopper'];
    const page = await device('cards');
    await page.goto('/cards.html');
    await page.setInputFiles('#file-input', {
        name: 'informatik.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
            JSON.stringify({
                set: {
                    prompt: 'Wer ist das?',
                    labelParts: ['vorname', 'nachname'],
                    modes: ['pickLabel', 'recall'],
                },
                cards: names.map((name) => {
                    const [vorname, nachname] = name.split(' ', 2);
                    return { type: 'identify', labels: { vorname, nachname }, media: PIXEL };
                }),
            })
        ),
    });
    const verdict = page.locator('#answer-verdict');
    const nameOfCard = async (): Promise<string> =>
        page.locator('.identify-reveal-name').innerText();
    for (const position of ['1', '2', '3']) {
        await expect(page.locator('#cards-position')).toHaveText(position);
        await expect(page.locator('#question-text')).toHaveText('Wer ist das?');
        await expect(page.locator('.identify-choice')).toHaveCount(3);
        await page.keyboard.press('1');
        const chosen = await page.locator('.identify-choice.selected').innerText();
        await page.click('#show-answer');
        const isRight = chosen.includes(await nameOfCard());
        await expect(verdict).toHaveText(isRight ? 'Richtig' : 'Noch nicht richtig');
        await page.click('#next-card');
    }
    await expect(page.locator('#feedback')).toBeVisible();

    // Two days of practice later.
    await page.evaluate(() => {
        const progress = JSON.parse(localStorage.getItem('spacedRepetitionData') ?? '{}') as Record<
            string,
            { step: number }
        >;
        for (const entry of Object.values(progress)) entry.step = 2;
        localStorage.setItem('spacedRepetitionData', JSON.stringify(progress));
    });
    await page.reload();
    await page.click('#start-selected-decks');
    const question = await page.locator('#question-text').innerText();
    const surname = question.split(' ').at(-1) ?? '';
    const person = names.find((name) => name.endsWith(surname)) ?? '';
    expect(question).toBe(`Wer ist das? · ＿＿ ${surname}`);
    await page.fill('#user-answer-input', person.split(' ', 1)[0] ?? '');
    await page.click('#show-answer');
    await expect(verdict).toHaveText(/^(?:Richtig|Fehler behoben!)$/);
});

test('a deck with a broken card still loads, and the author is told', async ({ device }) => {
    const page = await openDeck(
        device,
        [null, { question: 'Baujahr?', answer: 1984, categories: [2024] }],
        'handwritten.json'
    );
    await expect(page.getByText('1 Karte ausgelassen')).toBeVisible();
    await page.fill('#user-answer-input', '1984');
    await page.click('#show-answer');
    await expect(page.locator('#answer-verdict')).toHaveText('Richtig');
    await page.goto('/cards.html');
    await expect(page.locator('#saved-decks')).toContainText('handwritten');
});
