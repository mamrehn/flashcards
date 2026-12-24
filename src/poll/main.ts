/**
 * Live polls: for the election of the class representatives, for the
 * destination of the next excursion, or for a quick round of "Wer …?". Every
 * vote is secret, and nobody gets points.
 */
import type { Role } from '../live/session-store.ts';
import { findStartingPoint } from '../live/starting-point.ts';
import { byId, onClick, setHidden } from '../shared/dom.ts';
import { drawStaticIcons } from '../shared/icons.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';
import { PollHost } from './host/poll-host.ts';
import { PollPlayer } from './player/poll-player.ts';
import { activeSession } from './session.ts';

const buttons = {
    host: byId('host-btn', HTMLButtonElement),
    player: byId('player-btn', HTMLButtonElement),
    resumeHost: byId('reconnect-host-btn', HTMLButtonElement),
    resumePlayer: byId('reconnect-player-btn', HTMLButtonElement),
};

/** Offers the way back into a room that was left without an end. */
function offerReturn(): void {
    const role = activeSession.load()?.role;
    setHidden(buttons.resumeHost, role !== 'host');
    setHidden(buttons.resumePlayer, role !== 'player');
}

const host = new PollHost(offerReturn);
const player = new PollPlayer(offerReturn);
const roomInAddress = new URLSearchParams(location.search).get('room');

function resume(role: Role): void {
    const session = activeSession.load();
    if (session?.role !== role) return;
    if (role === 'host') host.resume(session);
    else player.resume(session);
}

onClick(buttons.host, () => host.open());
onClick(buttons.player, () => {
    player.openForm(roomInAddress?.toUpperCase() ?? '');
});
onClick(buttons.resumeHost, () => {
    resume('host');
});
onClick(buttons.resumePlayer, () => {
    resume('player');
});

function start(): void {
    const start = findStartingPoint(activeSession.load(), roomInAddress);
    if (start.kind === 'join' && start.forgetsSession) activeSession.clear();
    offerReturn();
    if (start.kind === 'resume') player.resume(start.session);
    else if (start.kind === 'join') player.openForm(start.roomId);
}

drawStaticIcons();
registerServiceWorker();
start();
