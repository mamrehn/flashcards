/**
 * Notes to this tab for right after its next load: some things end with a
 * reload, which leaves nothing of the old quiz behind.
 */
import { tabStorage } from '../shared/storage.ts';
import { showMessage } from '../shared/toast.ts';

/** Goes straight to the preparation of a new quiz. */
const NEW_QUIZ_KEY = 'quiz_host_restart';
const NOTICE_KEY = 'quiz_notice';

/** Reads a note, once. */
function take(key: string): string | null {
    const value = tabStorage.read(key);
    tabStorage.remove(key);
    return value;
}

export function reloadForNewQuiz(): void {
    tabStorage.write(NEW_QUIZ_KEY, '1');
    location.reload();
}

export function reloadWithNotice(text: string): void {
    tabStorage.write(NOTICE_KEY, text);
    location.reload();
}

export function isNewQuizWanted(): boolean {
    return take(NEW_QUIZ_KEY) !== null;
}

export function showKeptNotice(): void {
    const text = take(NOTICE_KEY);
    if (text) showMessage(text);
}
