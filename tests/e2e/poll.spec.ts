/**
 * Poll (poll.html): joining, locked rooms with knocking, renames by the teacher,
 * and secret votes without a time limit: what the election of a class
 * representative depends on.
 */
import type { Locator, Page } from '@playwright/test';
import { breakConnection, type Device, dropConnection, expect, filled, test } from './fixtures.ts';

interface HostedPoll {
    readonly host: Page;
    readonly code: string;
}

async function hostPoll(device: Device): Promise<HostedPoll> {
    const host = await device('host');
    await host.goto('/poll.html');
    await host.click('#host-btn');
    const roomId = host.locator('#room-id');
    await expect(roomId).toHaveText(/^\S{2} \S{2}$/);
    return { host, code: (await roomId.innerText()).replaceAll(' ', '') };
}

async function openJoinForm(device: Device, code: string, name: string): Promise<Page> {
    const page = await device(name);
    await page.goto(`/poll.html?room=${code}`);
    await page.fill('#player-name-input', name);
    return page;
}

async function joinPoll(device: Device, code: string, name: string): Promise<Page> {
    const page = await openJoinForm(device, code, name);
    await page.click('#join-btn');
    return page;
}

const loggedInAs = (page: Page, name: string): Promise<void> =>
    expect(page.locator('#player-name-display')).toHaveText(`Du bist drin, ${name}!`);

type PagesOf<Names extends readonly string[]> = { [Index in keyof Names]: Page };

/** One after the other, so the names keep their order on the board. */
async function joinAll<const Names extends readonly string[]>(
    device: Device,
    code: string,
    names: Names
): Promise<PagesOf<Names>> {
    const pages: Page[] = [];
    for (const name of names) {
        const page = await joinPoll(device, code, name);
        await loggedInAs(page, name);
        pages.push(page);
    }
    return pages as PagesOf<Names>;
}

const pick = (page: Page, name: string): Locator =>
    page.locator('#rank-options button', { hasText: name });
const chips = (host: Page): Locator => host.locator('#players-list .player-chip');

test('names: emoji-only is refused, emoji are stripped, a double tap joins once', async ({
    device,
}) => {
    const { host, code } = await hostPoll(device);

    const emoji = await joinPoll(device, code, '😀😀');
    await expect(emoji.locator('#toast-notification')).toContainText('Emojis');
    await expect(chips(host)).toHaveCount(0);

    const anna = await joinPoll(device, code, 'Anna 😀');
    await loggedInAs(anna, 'Anna');

    const ben = await openJoinForm(device, code, 'Ben');
    // Impatient taps while the server wakes up used to open a second socket.
    await ben.locator('#join-btn').evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
        button.click();
    });
    await loggedInAs(ben, 'Ben');
    await ben.waitForTimeout(800);
    await expect(chips(host)).toHaveText(['Anna', 'Ben']);
});

test('locked room: newcomers knock, known sessions rejoin, a lost session gets its seat back', async ({
    device,
}) => {
    const { host, code } = await hostPoll(device);
    const anna = await joinPoll(device, code, 'Anna');
    await loggedInAs(anna, 'Anna');

    await host.click('#room-lock-btn');
    await expect(host.locator('#room-lock-btn')).toContainText('gesperrt');

    await test.step('a newcomer knocks and is admitted', async () => {
        const cara = await joinPoll(device, code, 'Cara');
        await expect(cara.locator('#player-name-display')).toContainText('angeklopft');
        await expect(host.locator('#knock-list')).toContainText('Cara');
        await host.click('#knock-list .knock-admit');
        await loggedInAs(cara, 'Cara');
        await expect(host.locator('#knock-panel')).toBeHidden();
    });

    await test.step('a reload rejoins without knocking', async () => {
        await anna.reload();
        await expect(anna.locator('#player-waiting-status')).toContainText('Wieder verbunden');
        await expect(host.locator('#knock-list .knock-item')).toHaveCount(0);
    });

    await test.step('without the saved session, the teacher reassigns the old seat', async () => {
        await anna.context().close();
        await expect(host.locator('#players-list .player-chip.disconnected')).toHaveText('Anna');
        const annaAgain = await joinPoll(device, code, 'Anna');
        const seat = host.locator('#knock-list .knock-seat');
        // The dropped-out seat with the same name is offered first.
        await expect(seat.locator('option').nth(1)).toHaveText('Anna');
        await seat.selectOption({ index: 1 });
        await expect(annaAgain.locator('#player-waiting-status')).toContainText('Wieder verbunden');
        await expect(chips(host)).toHaveText(['Anna', 'Cara']);
    });
});

test('the join link fills in the code, also in the browser that hosts the poll', async ({
    device,
}) => {
    const { host, code } = await hostPoll(device);
    const second = await host.context().newPage();
    await second.goto(`/poll.html?room=${code}`);
    await expect(second.locator('#room-code-input')).toHaveValue(code);
    await second.fill('#player-name-input', 'Mia');
    await second.click('#join-btn');
    await loggedInAs(second, 'Mia');
});

test('the teacher renames a player and the new name sticks', async ({ device }) => {
    const { host, code } = await hostPoll(device);
    const ben = await joinPoll(device, code, 'Ben');
    await loggedInAs(ben, 'Ben');

    await chips(host).filter({ hasText: 'Ben' }).click();
    await host.fill('.ui-modal-input', 'Benjamin 🔥');
    await host.click('.ui-modal-confirm');
    await loggedInAs(ben, 'Benjamin');
    await expect(chips(host)).toHaveText(['Benjamin']);

    await ben.reload();
    await loggedInAs(ben, 'Benjamin');
});

test('untimed secret vote: no timer, no auto-submit, ballots counted on reveal', async ({
    device,
}) => {
    const { host, code } = await hostPoll(device);
    const voters = await joinAll(device, code, ['Anna', 'Ben', 'Cara']);
    const [first, , last] = voters;

    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
    await host.check('#composer-untimed');
    await host.click('#start-vote-btn');
    await expect(host.locator('#host-voting')).toBeVisible();
    await expect(host.locator('#host-timer-container')).toBeHidden();

    for (const page of voters) await expect(page.locator('#player-vote')).toBeVisible();
    await expect(last.locator('#player-timer-container')).toBeHidden();
    await expect(last.locator('#player-vote-hint')).toContainText('Geheim');
    // An untimed vote must not close or auto-submit on its own.
    await host.waitForTimeout(2500);
    await expect(last.locator('#player-vote')).toBeVisible();

    for (const page of voters) {
        await page.locator('#rank-options button', { hasText: 'Cara' }).click();
        await page.click('#submit-vote-btn');
    }

    // Everyone connected voted → the vote ends, ballots are collected.
    await expect(host.locator('#host-reveal')).toBeVisible();
    await expect(host.locator('#host-podium-list li').first()).toContainText('Cara');
    await expect(host.locator('#host-podium-list li').first()).toContainText('3 Stimmen');
    await expect(host.locator('#host-reveal-turnout')).toHaveText('3 von 3 haben abgestimmt');
    await expect(host.locator('#host-reveal-meta')).toContainText('Geheim abgestimmt');
    await expect(first.locator('#player-podium-list')).toContainText('Cara');
});

test('a timed vote that ended early cannot close the next vote', async ({ device }) => {
    const { host, code } = await hostPoll(device);
    const voters = await joinAll(device, code, ['Anna', 'Ben']);
    const [first] = voters;

    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wohin geht der Ausflug?');
    await host.fill('#composer-duration', '5');
    await host.click('#start-vote-btn');
    for (const page of voters) await expect(page.locator('#player-vote')).toBeVisible();

    // The time bars fill up; the grace period after it (5 s) lets late ballots
    // in. Both vote inside it, so the vote ends early.
    const bars = [host.locator('#host-timer-bar'), first.locator('#player-timer-bar')];
    for (const bar of bars) expect(await filled(bar)).toBeLessThan(100);
    await host.waitForTimeout(5500);
    for (const bar of bars) expect(await filled(bar)).toBe(100);
    for (const page of voters) {
        await page.locator('#rank-options button').first().click();
        await page.click('#submit-vote-btn');
    }
    await expect(host.locator('#host-reveal')).toBeVisible();

    // The teacher starts the next vote at once, inside the old grace period.
    await host.click('#next-question-btn');
    await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
    await host.check('#composer-untimed');
    await host.click('#start-vote-btn');
    await expect(host.locator('#host-voting')).toBeVisible();

    // The old grace timer used to fire now and close this vote unanswered.
    await host.waitForTimeout(5500);
    await expect(host.locator('#host-voting')).toBeVisible();
    await expect(first.locator('#player-vote')).toBeVisible();
});

test('two favourites: the order counts, a tap takes a place back, the own vote stays folded', async ({
    device,
}) => {
    const { host, code } = await hostPoll(device);
    const anna = await joinPoll(device, code, 'Anna');
    await loggedInAs(anna, 'Anna');

    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wohin geht der Wandertag?');
    await host.getByText('Eigene Antworten').click();
    await host.click('#add-option-btn');
    for (const [i, place] of ['Tiergarten', 'Kletterhalle', 'Altstadt'].entries()) {
        await host.locator('#composer-options input').nth(i).fill(place);
    }
    await host.fill('#composer-picks', '2');
    await host.check('#composer-untimed');
    await host.click('#start-vote-btn');

    const choice = (name: string): Locator =>
        anna.locator('#rank-options button', { hasText: name });
    const send = anna.locator('#submit-vote-btn');
    await expect(send).toHaveText('Tippe bis zu zwei Favoriten an');
    await expect(send).toBeDisabled();
    await choice('Altstadt').click();
    await choice('Kletterhalle').click();
    await expect(choice('Kletterhalle').locator('.choice-rank')).toHaveText('2');
    await expect(choice('Tiergarten')).toBeDisabled();
    // Taken back: the second one moves up.
    await choice('Altstadt').click();
    await expect(choice('Kletterhalle').locator('.choice-rank')).toHaveText('1');
    await choice('Tiergarten').click();
    await send.click();

    await expect(host.locator('#host-podium-list .podium-name')).toHaveText([
        'Kletterhalle',
        'Tiergarten',
        'Altstadt',
    ]);
    await expect(host.locator('#host-reveal-meta')).toContainText('Platz 1 zählt zwei Punkte');
    const own = anna.locator('#player-picks-echo');
    await expect(own.locator('ol')).toBeHidden();
    await own.locator('summary').click();
    await expect(own.locator('li')).toHaveText(['Kletterhalle', 'Tiergarten']);
});

test('a dropped phone keeps its choice, and nobody is shown with 0 votes', async ({ device }) => {
    const { host, code } = await hostPoll(device);
    const voters = await joinAll(device, code, ['Anna', 'Ben', 'Cara', 'Dora']);
    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
    await host.check('#composer-untimed');
    await host.click('#start-vote-btn');
    const [anna, ben, ...others] = voters;

    await test.step('chosen but not sent: still chosen after a drop and after a reload', async () => {
        await pick(anna, 'Cara').click();
        await pick(ben, 'Cara').click();
        await anna
            .locator('#rank-options .choice')
            .first()
            .evaluate((choice) => {
                choice.dataset['beforeDrop'] = '';
            });
        await dropConnection(anna);
        // Drawn anew: the server has sent the question again.
        await expect(anna.locator('[data-before-drop]')).toHaveCount(0);
        await expect(pick(anna, 'Cara')).toHaveAttribute('aria-pressed', 'true');
        await ben.reload();
        await expect(pick(ben, 'Cara')).toHaveAttribute('aria-pressed', 'true');
    });

    for (const page of others) await pick(page, 'Cara').click();
    for (const page of voters) await page.click('#submit-vote-btn');
    for (const list of ['#host-podium-list', '#player-podium-list']) {
        const page = list.startsWith('#host') ? host : anna;
        await expect(page.locator(`${list} .podium-name`)).toHaveText(['Cara']);
    }

    await test.step('a reload on the result keeps the question and counts votes', async () => {
        await ben.reload();
        await expect(ben.locator('#player-reveal-question')).toHaveText(
            'Wer soll Klassensprecher werden?'
        );
        await expect(ben.locator('#player-podium-list li')).toContainText('4 Stimmen');
        await ben.locator('#player-picks-echo summary').click();
        await expect(ben.locator('#player-picks-echo li')).toHaveText(['Cara']);
    });

    await test.step('the same question again starts empty', async () => {
        await host.click('#next-question-btn');
        await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
        await host.click('#start-vote-btn');
        for (const page of [anna, ben]) {
            await expect(page.locator('#player-vote')).toBeVisible();
            await expect(page.locator('#rank-options .picked')).toHaveCount(0);
        }
    });
});

test('a relay restart while the votes are collected does not block the next vote', async ({
    device,
    relay,
}) => {
    const { host, code } = await hostPoll(device);
    const [first] = await joinAll(device, code, ['Anna', 'Ben']);
    const start = async (): Promise<void> => {
        await host.fill('#composer-question', 'Wohin geht der Ausflug?');
        await host.check('#composer-untimed');
        await host.click('#start-vote-btn');
    };
    await host.click('#show-composer-btn');
    await start();
    // The answer to the request for the ballots gets lost in the restart.
    await host.evaluate(() => {
        for (const socket of globalThis.testSockets) socket.send = () => undefined;
    });
    await host.click('#end-vote-btn');
    await relay.restart();
    await expect(host.locator('#host-composer')).toBeVisible({ timeout: 30_000 });
    await expect(chips(host).and(host.locator(':not(.disconnected)'))).toHaveCount(2, {
        timeout: 30_000,
    });
    await start();
    await expect(first.locator('#player-vote')).toBeVisible();
    await expect(host.locator('#end-vote-btn')).toBeEnabled();
});

test('nobody voted: said in one line, not everyone in first place', async ({ device }) => {
    const { host, code } = await hostPoll(device);
    for (const name of ['Anna', 'Ben']) await loggedInAs(await joinPoll(device, code, name), name);
    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
    await host.click('#start-vote-btn');
    await host.click('#end-vote-btn');
    await expect(host.locator('#host-podium-list li')).toHaveText(['Es wurde nicht abgestimmt.']);
});

test('the same answer twice is refused: its votes would be split', async ({ device }) => {
    const { host } = await hostPoll(device);
    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wohin geht der Wandertag?');
    await host.getByText('Eigene Antworten').click();
    await host.locator('#composer-options input').nth(0).fill('Altstadt');
    await host.locator('#composer-options input').nth(1).fill('Altstadt ');
    await host.click('#start-vote-btn');
    await expect(host.locator('#toast-notification')).toContainText('steht zweimal da');
    await expect(host.locator('#host-composer')).toBeVisible();
});

test('a poll that ends while the line is down ends for everybody', async ({ device }) => {
    const { host, code } = await hostPoll(device);
    const [anna] = await joinAll(device, code, ['Anna', 'Ben']);
    await host.click('#show-composer-btn');
    await host.fill('#composer-question', 'Wer soll Klassensprecher werden?');
    await host.click('#start-vote-btn');
    await host.click('#end-vote-btn');
    await expect(host.locator('#host-podium-list')).toBeVisible();
    await breakConnection(host);
    await host.click('#end-session-btn');
    await host.click('.ui-modal-confirm');
    await expect(anna.locator('#role-selection')).toBeVisible();
    await expect(host.locator('#role-selection')).toBeVisible();
});
