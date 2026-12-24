/** Live quiz (quiz.html): choosing questions, joining, the waiting room. */
import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { greeting, hostQuiz, joinQuiz, openRoom } from './quiz-classroom.ts';

test('lobby: emoji stripped, a tap gives a random name the player cannot undo', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    await joinQuiz(device, code, 'Mia');
    const rude = await joinQuiz(device, code, 'Rüpel 💩');
    const names = host.locator('#players-list .player-name');
    await expect(names).toHaveText(['Mia', 'Rüpel']);

    await host
        .locator('#players-list .player-item', { hasText: 'Rüpel' })
        .locator('.player-rename-btn')
        .click();
    await host.click('.ui-modal-confirm');

    await expect(greeting(rude)).not.toContainText('Rüpel');
    const text = await greeting(rude).innerText();
    const newName = text.replace('Du bist drin, ', '').replace('!', '');
    // An adjective and an animal with the same initial, e.g. "Brave Badger".
    expect(newName).toMatch(/^([A-Z])[a-z]+ \1[a-z]+$/);
    await expect(names).toHaveText(['Mia', newName]);

    await rude.reload();
    await expect(greeting(rude)).toContainText(newName);
});

test('lobby: the figure of a player shows on the board and survives a reload', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    const onBoard = host.locator('#players-list .player-avatar');
    const own = mia.locator('#lobby-avatar-base');
    await expect(onBoard).toHaveText('🧑');

    await mia.getByRole('radio', { name: 'Frau' }).click();
    await mia.getByRole('radio', { name: 'Astronaut*in' }).click();
    await expect(onBoard).toHaveText('👩‍🚀');
    await expect(own).toHaveText('👩‍🚀');

    await mia.reload();
    await expect(greeting(mia)).toHaveText('Du bist drin, Mia!');
    await expect(own).toHaveText('👩‍🚀');
    // The same job again takes it off.
    await mia.getByRole('radio', { name: 'Astronaut*in' }).click();
    await expect(onBoard).toHaveText('👩');
});

test('lobby: the teacher picks the music in the vote list, the phones only see their vote', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    const music = (name: string): Locator =>
        host.locator('#host-music-list').getByRole('button', { name });

    await expect(host.locator('#host-music-list button')).toHaveCount(6);
    await mia.getByRole('button', { name: 'LoFi' }).click();
    await expect(mia.getByRole('button', { name: 'LoFi' })).toHaveAttribute('aria-pressed', 'true');
    await expect(music('LoFi, 1 Stimme')).toHaveAttribute('aria-pressed', 'false');

    await music('Klassik').click();
    await expect(music('Klassik')).toHaveAttribute('aria-pressed', 'true');
    await expect(host.locator('#host-music-list [aria-pressed="true"]')).toHaveCount(1);
    await expect(mia.locator('#lobby-music-options svg')).toHaveCount(0);
    await expect(mia.locator('#lobby-music-options [aria-pressed="true"]')).toHaveText('LoFi');
    await expect(host.locator('#qr-container')).not.toContainText('Klassenziel');
});

test('the join link fills in the code, also in the browser that hosts the quiz', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const second = await host.context().newPage();
    await second.goto(`/quiz.html?host=${code}`);
    await expect(second.locator('#room-code-input')).toHaveValue(code);
    await second.fill('#player-name-input', 'Mia');
    await second.click('#join-btn');
    await expect(greeting(second)).toHaveText('Du bist drin, Mia!');

    // Each tab comes back as what it was.
    await second.reload();
    await expect(greeting(second)).toHaveText('Du bist drin, Mia!');
    await host.reload();
    await expect(host.locator('#reconnect-host-btn')).toBeVisible();
    await expect(host.locator('#reconnect-player-btn')).toBeHidden();
});

test('an expired room sends the host back to a start page that works', async ({ device }) => {
    const { host } = await hostQuiz(device);
    await Promise.all([
        host.waitForEvent('load'),
        host.evaluate(() => {
            const data = JSON.stringify({ type: 'quiz_terminated' });
            globalThis.testSockets.at(-1)?.dispatchEvent(new MessageEvent('message', { data }));
        }),
    ]);
    await expect(host.locator('#toast-notification')).toContainText('zwei Stunden');
    await host.click('#host-btn');
    // Set up twice, every button would do its work twice.
    await openRoom(host);
    await expect(host.locator('#questions-container .question-item')).toHaveCount(2);
});

const TOPIC_DECK = {
    cards: [
        { question: 'A?', options: ['1', '2'], correct: [0], categories: ['Netzwerke'] },
        { question: 'B?', options: ['1', '2'], correct: [0], categories: ['Netzwerke'] },
        { question: 'C?', options: ['1', '2'], correct: [1], categories: ['Python'] },
    ],
};

function jsonFile(content: unknown): { mimeType: string; buffer: Buffer } {
    return { mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) };
}

test('questions: topics can be left out, own ones added, single ones removed', async ({
    device,
}) => {
    const host = await device('host');
    await host.goto('/quiz.html');
    await host.click('#host-btn');
    await host.setInputFiles('#json-file', { name: 'deck.json', ...jsonFile(TOPIC_DECK) });
    const summary = host.locator('#category-filter-summary');
    await expect(summary).toHaveText('3 Fragen ausgewählt');
    await host.getByRole('button', { name: 'Netzwerke' }).click();
    await expect(summary).toHaveText('1 Frage ausgewählt');
    await host.click('#category-filter-toggle-all');
    await expect(summary).toHaveText('3 Fragen ausgewählt');

    await host.click('#manual-question-details summary');
    await host.fill('#question-text', 'Eigene Frage?');
    await host.getByLabel('Antwort 1', { exact: true }).fill('Ja');
    await host.getByLabel('Antwort 2', { exact: true }).fill('Nein');
    await host.getByRole('button', { name: 'Frage hinzufügen' }).click();
    await expect(host.locator('#toast-notification')).toContainText('richtige Antwort');
    await host.getByLabel('Antwort 1 ist richtig').check();
    await host.getByRole('button', { name: 'Frage hinzufügen' }).click();
    await expect(summary).toHaveText('4 Fragen ausgewählt');
    await expect(host.getByRole('button', { name: 'Ohne Thema' })).toBeVisible();

    await host.click('#questions-list summary');
    await host.getByRole('button', { name: 'Frage 4 entfernen' }).click();
    await expect(host.locator('.question-item')).toHaveCount(3);
    await expect(summary).toHaveText('3 Fragen ausgewählt');
});
