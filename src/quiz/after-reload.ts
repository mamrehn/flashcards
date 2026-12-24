/**
 * Notes to this tab for right after its next load: some things end with a
 * reload, which leaves nothing of the old quiz behind.
 */
import { showMessage } from '../shared/toast.ts';

/** Goes straight to the preparation of a new quiz. */
const NEW_QUIZ_KEY = 'quiz_host_restart';
const NOTICE_KEY = 'quiz_notice';

function keep(key: string, value: string): void {
    try {
        sessionStorage.setItem(key, value);
    } catch {
        /* private mode: the first screen comes without a word */
    }
}

/** Reads a note, once. */
function take(key: string): string | null {
    try {
        const value = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        return value;
    } catch {
        return null; // private mode
    }
}

export function reloadForNewQuiz(): void {
    keep(NEW_QUIZ_KEY, '1');
    location.reload();
}

export function reloadWithNotice(text: string): void {
    keep(NOTICE_KEY, text);
    location.reload();
}

export function isNewQuizWanted(): boolean {
    return take(NEW_QUIZ_KEY) !== null;
}

export function showKeptNotice(): void {
    const text = take(NOTICE_KEY);
    if (text) showMessage(text);
}
