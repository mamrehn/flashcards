import { make } from './dom.ts';

/** Safari reads the file only after the click: revoked at once, it would be empty. */
const REVOKE_AFTER_MS = 60_000;

/** Offers a text as a file. */
export function downloadText(name: string, type: string, content: string): void {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = make('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, REVOKE_AFTER_MS);
}
