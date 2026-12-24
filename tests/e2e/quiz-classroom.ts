/** A class that plays the live quiz: what the tests of quiz.html share. */
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { type Device, expect } from './fixtures.ts';

const DATA = path.join(import.meta.dirname, 'data');
export const DECK = path.join(DATA, 'quiz-two-questions.json');
export const CODE_DECK = path.join(DATA, 'quiz-code-question.json');
export const MATCHING_DECK = path.join(DATA, 'quiz-matching-question.json');

export interface HostedQuiz {
    readonly host: Page;
    readonly code: string;
}

export interface QuizSetup {
    readonly deck: string;
    readonly importNote: string;
    readonly seconds: readonly [min: number, max: number];
}

export const TWO_QUESTIONS: QuizSetup = {
    deck: DECK,
    importNote: 'Importiert: 2 Multiple-Choice-Fragen',
    seconds: [15, 20],
};

/** Loads a deck on the setup page and opens a room. */
export async function openRoom(
    host: Page,
    { deck, importNote, seconds }: QuizSetup = TWO_QUESTIONS
): Promise<string> {
    await host.setInputFiles('#json-file', deck);
    await expect(host.locator('#file-status')).toContainText(importNote);
    await host.fill('#question-duration-min', String(seconds[0]));
    await host.fill('#question-duration-max', String(seconds[1]));
    await host.click('#start-quiz-btn');
    const roomId = host.locator('#room-id');
    await expect(roomId).toHaveText(/^\S{2} \S{2}$/);
    return (await roomId.innerText()).replaceAll(' ', '');
}

export async function hostQuiz(device: Device, setup?: QuizSetup): Promise<HostedQuiz> {
    const host = await device('host');
    await host.goto('/quiz.html');
    await host.click('#host-btn');
    return { host, code: await openRoom(host, setup) };
}

export const greeting = (page: Page): Locator => page.locator('#lobby-welcome-title');

export async function joinQuiz(device: Device, code: string, name: string): Promise<Page> {
    const page = await device(name);
    await page.goto(`/quiz.html?host=${code}`);
    // The code comes from the link; the name field has focus and the phone
    // keyboard's Enter ("Los") joins.
    await expect(page.locator('#player-name-input')).toBeFocused();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(greeting(page)).toHaveText(/^Du bist drin, /);
    return page;
}

/** Picks the first option and sends it, once the question accepts input. */
export async function answer(
    page: Page,
    optionSelector = '.option-btn:not([disabled])'
): Promise<void> {
    await page.locator(`#player-question ${optionSelector}`).first().click();
    await page.click('#submit-answer-btn');
}

/** The way of the teacher from the solution to the next question. */
export async function nextQuestion(host: Page): Promise<void> {
    await host.click('#show-standings-btn');
    await host.click('#show-next-btn');
}

export const optionNamed = (page: Page, text: string): Locator =>
    page.locator('#player-question .option-btn', { has: page.getByText(text, { exact: true }) });
