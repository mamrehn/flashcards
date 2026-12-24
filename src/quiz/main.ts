/**
 * The live quiz. The teacher leads it at the board, the students answer on
 * their phones; the relay in server/ passes the messages on.
 */
import { offerReturn, StartScreen } from '../live/start-screen.ts';
import { drawStaticIcons } from '../shared/icons.ts';
import { registerServiceWorker } from '../shared/service-worker-registration.ts';
import { isNewQuizWanted, showKeptNotice } from './after-reload.ts';
import { QuizHost } from './host/quiz-host.ts';
import { QuizPlayer } from './player/quiz-player.ts';
import { activeSession } from './session.ts';

const onLeave = (): void => offerReturn(activeSession);

drawStaticIcons();
registerServiceWorker();
const host = new QuizHost(onLeave);
const startScreen = new StartScreen({
    store: activeSession,
    parameter: 'host',
    host,
    player: new QuizPlayer(onLeave),
});
if (isNewQuizWanted()) host.open();
else startScreen.start();
showKeptNotice();
