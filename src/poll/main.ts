/**
 * Live polls: for the election of the class representatives, for the
 * destination of the next excursion, or for a quick round of "Wer …?". Every
 * vote is secret, and nobody gets points.
 */
import { offerReturn, StartScreen } from '../live/start-screen.ts';
import { drawStaticIcons } from '../shared/icons.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';
import { PollHost } from './host/poll-host.ts';
import { PollPlayer } from './player/poll-player.ts';
import { activeSession } from './session.ts';

const onLeave = (): void => offerReturn(activeSession);

drawStaticIcons();
registerServiceWorker();
new StartScreen({
    store: activeSession,
    parameter: 'room',
    host: new PollHost(onLeave),
    player: new PollPlayer(onLeave),
}).start();
