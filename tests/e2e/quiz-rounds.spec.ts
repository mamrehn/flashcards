/** Live quiz (quiz.html): questions, answers, results and the podium. */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
    answer,
    CODE_DECK,
    hostQuiz,
    joinQuiz,
    MATCHING_DECK,
    nextQuestion,
    optionNamed,
    TWO_QUESTIONS,
} from './quiz-classroom.ts';

test('a code snippet reaches the host screen and the phones, line breaks intact', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device, { ...TWO_QUESTIONS, deck: CODE_DECK });
    const mia = await joinQuiz(device, code, 'Mia');
    const snippet = 'for i in range(3):\n    print(i)';
    const hostCode = host.locator('#current-question-code');
    const phoneCode = mia.locator('#player-question-code');

    const checkSnippet = async (): Promise<void> => {
        // Highlighted as Python on both screens, with the language label.
        for (const element of [hostCode, phoneCode]) {
            await expect(element).toBeVisible();
            expect(await element.textContent()).toBe(snippet);
            await expect(element.locator('.hljs-keyword').first()).toHaveText('for');
            await expect(element).toHaveAttribute('data-language', 'Python');
        }
    };
    /** One of the options of the other question is a program. */
    const checkCodeOption = async (): Promise<void> => {
        for (const element of [hostCode, phoneCode]) await expect(element).toBeHidden();
        for (const options of [
            host.locator('#host-current-options'),
            mia.locator('#player-question'),
        ]) {
            const option = options.locator('.option-text .code-block');
            await expect(option.locator('.hljs-keyword')).toHaveText('if');
            expect(await option.textContent()).toBe('if True:\n    print(1)');
        }
    };

    await host.click('#start-questions-btn');
    // The quiz shuffles its questions, so check both in whatever order they come.
    for (const number of [1, 2]) {
        await expect(mia.locator('#player-question-counter')).toHaveText(`Frage ${number} von 2`);
        const question = await host.locator('#current-question-text').innerText();
        const isAboutSnippet = question.includes('Schleife');
        await (isAboutSnippet ? checkSnippet() : checkCodeOption());
        await answer(mia);
        if (!isAboutSnippet) {
            await expect(host.locator('.solution-text .code-block')).toBeVisible();
        }
        if (number === 1) await nextQuestion(host);
    }
});

/** A tile on the matching board of a phone. */
function tile(page: Page, side: 'left' | 'right', text: string): Locator {
    return page
        .locator(`#player-question .match-item[data-side="${side}"]`)
        .and(page.getByText(text, { exact: true }));
}

/** Taps the term, then its assignment. */
async function pair(page: Page, term: string, assignment: string): Promise<void> {
    await tile(page, 'left', term).click();
    await tile(page, 'right', assignment).click();
}

test('a matching round: pairs on the phone, partial credit, results on both screens', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device, {
        deck: MATCHING_DECK,
        importNote: 'Importiert: 1 Zuordnungsfrage',
        seconds: [30, 30],
    });
    // The free-text card can't be played live; the matching card can.
    await expect(host.locator('#file-status')).toContainText('1 Freitext-Karte(n) übersprungen');
    const mia = await joinQuiz(device, code, 'Mia');
    const ben = await joinQuiz(device, code, 'Ben');
    await host.click('#start-questions-btn');

    await test.step('Mia pairs everything right, in either tap order', async () => {
        const send = mia.locator('#submit-answer-btn');
        // The button says how, and turns into "Absenden" with the first pair.
        await expect(send).toHaveText('Erst links, dann rechts antippen');
        await expect(send).toBeDisabled();
        // The projector shows both columns too, without the answers.
        await expect(host.locator('#host-current-options .host-match-item')).toHaveCount(7);
        await expect(tile(mia, 'right', 'Madrid')).toBeVisible();
        await pair(mia, 'Deutschland', 'Berlin');
        await expect(mia.locator('.match-pair')).toHaveText([/Deutschland\s*Berlin/]);
        await expect(send).toHaveText('Absenden');
        // One partner each: both tiles left their columns.
        await expect(tile(mia, 'left', 'Deutschland')).toHaveCount(0);
        await expect(tile(mia, 'right', 'Berlin')).toHaveCount(0);
        await expect(mia.locator('.match-progress')).toHaveText('1 von 3 Paaren');
        await tile(mia, 'right', 'Paris').click();
        await tile(mia, 'left', 'Frankreich').click();
        await pair(mia, 'Italien', 'Rom');
        // Nothing left to pair: the columns go, the distractor stays unpaired.
        await expect(mia.locator('.match-cols')).toHaveCount(0);
        await send.click();
        await expect(send).toContainText('Gesendet');
    });

    await test.step('Ben gets one of three, after taking a pair back', async () => {
        await pair(ben, 'Deutschland', 'Madrid');
        await ben.locator('.match-unlink').click();
        await expect(tile(ben, 'left', 'Deutschland')).toBeVisible();
        await pair(ben, 'Deutschland', 'Paris');
        await pair(ben, 'Frankreich', 'Berlin');
        await pair(ben, 'Italien', 'Rom');
        await ben.click('#submit-answer-btn');
    });

    await test.step('verdicts on the phones, pair counts on the projector', async () => {
        await expect(mia.locator('#result-label')).toHaveText('Richtig!');
        await expect(ben.locator('#result-label')).toHaveText('Teilweise richtig');
        await expect(ben.locator('#result-display')).toContainText('1 von 3 Paaren richtig');
        await expect(ben.locator('.answer-row[data-state="found"] .option-text')).toHaveText([
            'Italien → Rom',
        ]);
        await expect(ben.locator('.answer-row[data-state="missed"]')).toHaveCount(2);
        const solution = host.locator('#host-current-options li');
        const votes = (term: string): Locator =>
            solution.filter({ hasText: term }).locator('.solution-votes');
        await expect(votes('Italien')).toContainText('2-mal gewählt');
        await expect(votes('Deutschland')).toContainText('1-mal gewählt');
        await expect(solution.filter({ hasText: 'Madrid' })).toHaveText(
            '„Madrid“ passt zu keinem Begriff.'
        );
        // One with all pairs, one with a third of them: what was found counts.
        await expect(host.locator('#solution-summary')).toHaveText('Gemeinsam 67 % richtig');
    });

    await test.step('one right pair of three is a third of the points', async () => {
        await host.click('#show-results-btn');
        const points = async (name: string): Promise<number> => {
            const place = host.locator('.podium-place', { hasText: name });
            return Number.parseInt((await place.locator('.podium-score').textContent()) ?? '', 10);
        };
        const share = (await points('Ben')) / (await points('Mia'));
        // Both answered within a few seconds, so the speed bonus is about the
        // same: Ben's share is close to 1/3 of Mia's.
        expect(share).toBeGreaterThan(0.25);
        expect(share).toBeLessThan(0.4);
    });
});

test('equal points share a place', async ({ device }) => {
    const { host, code } = await hostQuiz(device);
    const phones = [await joinQuiz(device, code, 'Mia'), await joinQuiz(device, code, 'Ben')];
    await host.click('#start-questions-btn');
    await expect(host.locator('#current-question-text')).toBeVisible();
    const question = await host.locator('#current-question-text').innerText();
    const wrongOption = question === 'Welche sind Primzahlen?' ? '4' : 'Mars';
    for (const page of phones) {
        await optionNamed(page, wrongOption).click();
        await page.click('#submit-answer-btn');
        await expect(page.locator('#submit-answer-btn')).toContainText('Gesendet');
    }
    await host.click('#show-standings-btn');
    await expect(host.locator('#scoreboard-list .player-rank')).toHaveText(['1', '1']);
});

test('the question screen shows only what is needed to answer; the topic screen the rest', async ({
    device,
}) => {
    const { host, code } = await hostQuiz(device);
    const mia = await joinQuiz(device, code, 'Mia');
    await host.click('#start-questions-btn');

    const topic = host.locator('#phase-veil');
    await expect(topic).toHaveClass(/up/);
    await expect(topic).toContainText('Frage 1 von 2');
    await expect(topic.locator('#veil-double')).toBeHidden();

    await expect(mia.locator('#player-question')).toBeVisible();
    await expect(topic).not.toHaveClass(/up/);
    // The number is there for screen readers only.
    await expect(mia.locator('#player-question-counter')).toHaveClass(/sr-only/);
    await expect(host.locator('#question-counter')).toBeHidden();
    const send = mia.locator('#submit-answer-btn');
    await expect(send).toBeDisabled();

    // One of the two right options and a wrong one: partly right, and every
    // option says why.
    const question = await mia.locator('#player-question-text').innerText();
    const picks = question.includes('Primzahlen') ? ['2', '4'] : ['Jupiter', 'Mars'];
    for (const text of picks) await optionNamed(mia, text).click();
    await expect(send).toHaveText('Absenden');
    await send.click();
    await expect(mia.locator('#result-label')).toHaveText('Teilweise richtig');
    await expect(mia.locator('#result-display')).toContainText('1 von 3 richtig ausgewählt');
    // Nothing to sum up after one question, least of all "0 von 1 richtig".
    await expect(mia.locator('#result-tally')).toBeHidden();
    for (const state of ['found', 'missed', 'extra']) {
        await expect(mia.locator(`.answer-row[data-state="${state}"]`)).toHaveCount(1);
    }

    // The class result comes first. The last round counts double: the topic
    // screen says so, the question itself does not.
    await host.click('#show-standings-btn');
    await expect(host.locator('#class-result')).toContainText('Klassenziel 75 %');
    await host.click('#show-next-btn');
    await expect(topic.locator('#veil-double')).toBeVisible();
    await expect(topic).not.toHaveClass(/up/);
    for (const page of [host, mia]) {
        await expect(page.getByText(/Doppelte/).locator('visible=true')).toHaveCount(0);
    }
});

test('what is chosen counts when the time runs out', async ({ device }) => {
    const { host, code } = await hostQuiz(device, { ...TWO_QUESTIONS, seconds: [5, 5] });
    const mia = await joinQuiz(device, code, 'Mia');
    await host.click('#start-questions-btn');
    await mia.locator('#player-question .option-btn').first().click();
    await expect(mia.locator('#submit-answer-btn')).toHaveClass(/pulse-cta/);
    await expect(mia.locator('#submit-answer-btn')).toContainText('Gesendet');
    await expect(mia.locator('.auto-submit-note')).toBeVisible();
    await expect(host.locator('#answers-count')).toHaveText('1');
});
