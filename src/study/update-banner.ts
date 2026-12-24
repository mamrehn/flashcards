/** Says when the service worker has fetched a new version of the app. */
import { make, makeButton } from '../shared/dom.ts';
import { isPlainObject } from '../shared/json.ts';

function showBanner(): void {
    if (document.querySelector('#update-notification')) return;
    const banner = make(
        'div',
        '',
        make('span', '', 'Eine neue Version ist da.'),
        makeButton('', ['Neu laden'], () => {
            location.reload();
        }),
        makeButton('dismiss', ['Später'], () => {
            banner.remove();
        })
    );
    banner.id = 'update-notification';
    banner.setAttribute('role', 'status');
    document.body.append(banner);
}

export function announceUpdates(): void {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
        if (isPlainObject(data) && data['type'] === 'UPDATE_AVAILABLE') showBanner();
    });
}
