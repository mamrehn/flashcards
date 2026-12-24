/** Live quiz (quiz.html): restarts, reloads and lost connections in the middle of a lesson. */
import { dropConnection, expect, filled, test } from './fixtures.ts';
import { answer, greeting, hostQuiz, joinQuiz, openRoom } from './quiz-classroom.ts';

test('a reload of the host keeps the class; the deck is loaded once more', async ({ device }) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    await host.reload();
    // It pulses, and Playwright waits for a button to stand still.
    await host.click('#reconnect-host-btn', { force: true });
    await expect(host.locator('#toast-notification')).toContainText('Fragen verloren gegangen');
    await expect(host.locator('#host-setup')).toBeVisible();
    expect(await openRoom(host)).toBe(code);
    await expect(host.locator('#players-list .player-name')).toHaveText(['Mia']);
    await host.click('#start-questions-btn');
    await expect(mia.locator('#player-question')).toBeVisible();
});

test('a relay restart mid-question resumes the round; double click and reload are safe', async ({
    device,
    relay,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    const ben = await joinQuiz(device, code, 'Ben');
    const phones = [mia, ben];

    await host.click('#start-questions-btn');
    for (const page of phones) await expect(page.locator('#player-question')).toBeVisible();
    await expect(host.locator('#players-list .player-rename-btn')).toHaveCount(0);

    await test.step('the server restarts after Mia answered', async () => {
        await answer(mia);
        await expect(mia.locator('#submit-answer-btn')).toContainText('Gesendet');
        await expect(host.locator('#answers-count')).toHaveText('1');
        // Mark the current buttons so we can tell the resumed question apart.
        for (const page of phones) {
            await page.locator('.option-btn').evaluateAll((buttons) => {
                for (const button of buttons) button.dataset['stale'] = '1';
            });
        }
        await relay.restart();
        const resumed = '.option-btn:not([data-stale])';
        await expect(
            ben.locator(`#player-question ${resumed}:not([disabled])`).first()
        ).toBeVisible({ timeout: 30_000 });
        // Mia's answer survived the restart: her resumed question stays locked.
        await expect(mia.locator(`#player-question ${resumed}`).first()).toBeDisabled({
            timeout: 30_000,
        });
        await answer(ben, `${resumed}:not([disabled])`);
        await expect(host.locator('#show-standings-btn')).toBeVisible();
        for (const page of phones) await expect(page.locator('#player-result')).toBeVisible();
    });

    await test.step('a double click on "Nächste Frage" advances exactly one question', async () => {
        await host.click('#show-standings-btn');
        await host.locator('#show-next-btn').dblclick();
        for (const page of phones) {
            await expect(page.locator('#player-question-counter')).toHaveText('Frage 2 von 2');
        }
    });

    await test.step('the own place, and nobody else on the phone, also after a reload', async () => {
        for (const page of phones) await answer(page);
        // The last result stays until the podium is out.
        await expect(mia.locator('#player-result')).toBeVisible();
        await expect(host.locator('#question-counter')).toHaveText('Frage 2 von 2');
        await host.click('#show-results-btn');
        const end = mia.locator('#player-final-result');
        const headline = end.locator('#final-headline');
        await expect(headline).toHaveText(/^Platz [12]$/);
        await expect(end).not.toContainText('Ben');
        await mia.reload();
        await expect(headline).toHaveText(/^Platz [12]$/);
        await expect(end).not.toContainText('Ben');
    });

    await test.step('host and players start a second game', async () => {
        await expect(host.locator('#host-results')).toBeVisible();
        await expect(host.locator('#leaderboard .podium-place')).toHaveCount(2);
        await expect(host.locator('#leaderboard')).toContainText('Mia');
        // Mia leaves by herself; Ben is sent back when the host ends the room.
        await mia.click('#play-again-btn');
        await Promise.all([host.waitForEvent('load'), host.click('#new-quiz-btn')]);
        await expect(ben.locator('#player-btn')).toBeVisible();
        const secondCode = await openRoom(host);
        expect(secondCode).not.toBe(code);
        for (const [page, name] of [
            [mia, 'Mia'],
            [ben, 'Ben'],
        ] as const) {
            await page.click('#player-btn');
            await page.fill('#room-code-input', secondCode);
            await page.fill('#player-name-input', name);
            await page.click('#join-btn');
            await expect(greeting(page)).toHaveText(`Du bist drin, ${name}!`);
        }
        await expect(host.locator('#players-list')).toContainText('Mia');
        await expect(host.locator('#players-list')).toContainText('Ben');
    });
});

test('a round that ends while the host is offline still counts for everyone', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    const ben = await joinQuiz(device, code, 'Ben');
    await host.click('#start-questions-btn');
    // Right in either question of the deck, whichever comes first.
    const right = mia.locator('.option-btn', { hasText: /^\S?\s*(?:2|7|Jupiter|Saturn)$/ });
    await expect(right).toHaveCount(2);
    await right.first().click();
    await mia.click('#submit-answer-btn');
    await expect(host.locator('#answers-count')).toHaveText('1');

    // The last answer gets through, the results cannot leave any more.
    await host.evaluate(() => {
        Object.defineProperty(globalThis.testSockets.at(-1), 'readyState', {
            get: () => WebSocket.CLOSED,
        });
    });
    await answer(ben);
    await expect(host.locator('#show-standings-btn')).toBeVisible();
    await expect(mia.locator('#player-result')).toBeHidden();

    await dropConnection(host);
    for (const page of [mia, ben]) await expect(page.locator('#player-result')).toBeVisible();
    // The relay knew nothing of these points when the host came back.
    const earned = (await mia.locator('#result-points-pop').innerText()).replace('+', '');
    expect(Number(earned)).toBeGreaterThan(0);
    await host.click('#show-standings-btn');
    await expect(host.locator('#scoreboard-list .rank-row', { hasText: 'Mia' })).toContainText(
        earned
    );
});

test('a connection lost before the server has answered the join is tried again', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await device('Mia');
    await mia.goto(`/quiz.html?host=${code}`);
    // The line is cut the moment the join is sent.
    await mia.evaluate(() => {
        const Socket = WebSocket;
        class CutSocket extends Socket {
            override send(): void {
                Object.assign(globalThis, { WebSocket: Socket });
                this.close();
            }
        }
        Object.assign(globalThis, { WebSocket: CutSocket });
    });
    await mia.fill('#player-name-input', 'Mia');
    await mia.click('#join-btn');
    await expect(greeting(mia)).toHaveText('Du bist drin, Mia!');
    await expect(host.locator('#players-list .player-name')).toHaveText(['Mia']);
});

test('the time is a bar that fills, and goes on where it was after a dropout', async ({
    device,
    relay,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    await host.click('#start-questions-btn');
    await expect(mia.locator('#player-question')).toBeVisible();
    const own = mia.locator('#player-timer-bar');
    const bars = [host.locator('#timer-bar'), own];
    for (const bar of bars) expect(await filled(bar)).toBeLessThan(20);

    await mia.waitForTimeout(4000);
    for (const bar of bars) expect(await filled(bar)).toBeGreaterThan(18);
    await expect(mia.locator('.phone-timer .timer-track')).toHaveAttribute(
        'aria-label',
        /^Zeit: \d+ von (1[5-9]|20) Sekunden$/
    );

    await test.step('after a reload', async () => {
        const before = await filled(own);
        await mia.reload();
        await expect(mia.locator('#player-question')).toBeVisible();
        expect(await filled(own)).toBeGreaterThanOrEqual(before);
    });

    await test.step('after a restart of the relay', async () => {
        const options = mia.locator('#player-question .option-btn');
        await options.evaluateAll((buttons: HTMLElement[]) => {
            for (const button of buttons) button.dataset['stale'] = '1';
        });
        const before = await filled(own);
        await relay.restart();
        await expect(options.and(mia.locator(':not([data-stale])')).first()).toBeVisible({
            timeout: 30_000,
        });
        expect(await filled(own)).toBeGreaterThanOrEqual(before);
    });
});

test('leaving during a question: its countdown does not run on', async ({ device }) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    await host.click('#start-questions-btn');
    await expect(mia.locator('#player-question')).toBeVisible();
    await host.evaluate(() => {
        globalThis.testSockets.at(-1)?.send(JSON.stringify({ type: 'terminate' }));
    });
    await expect(mia.locator('#player-btn')).toBeVisible();
    const bar = mia.locator('#player-timer-bar');
    const before = await filled(bar);
    await mia.waitForTimeout(1500);
    expect(await filled(bar)).toBe(before);
    const states = await mia.evaluate(() =>
        globalThis.testSockets.map(({ readyState }) => readyState)
    );
    expect(states).toEqual([WebSocket.CLOSED]);
});
