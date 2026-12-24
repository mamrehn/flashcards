const TOAST_ID = 'toast-notification';
const SHOWN_MS = 4000;
const FADE_MS = 300;

/** A short message at the edge of the page. A new one takes the place of the last. */
export function showMessage(message: string, type: 'info' | 'error' = 'info'): void {
    document.querySelector(`#${TOAST_ID}`)?.remove();

    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.className = `toast-notification toast-${type}`;
    // Announce to assistive tech: errors assertively, everything else politely.
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    document.body.append(toast);
    requestAnimationFrame(() => {
        toast.classList.add('show');
    });

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.remove();
        }, FADE_MS);
    }, SHOWN_MS);
}
