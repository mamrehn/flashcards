import { byId, isHidden, setHidden } from '../shared/dom.ts';

const HOST_STEPS = ['host-lobby', 'host-composer', 'host-voting', 'host-reveal'] as const;
const PLAYER_STEPS = [
    'join-form',
    'player-waiting',
    'player-vote',
    'player-submitted',
    'player-reveal',
] as const;

type HostStep = (typeof HOST_STEPS)[number];
type PlayerStep = (typeof PLAYER_STEPS)[number];

/** The view carries the step as data-step (poll.css: the door moves with it). */
function showStep(view: string, steps: readonly string[], step: string): void {
    const shown = byId(step, HTMLElement);
    const isNew = isHidden(shown);
    for (const id of steps) setHidden(byId(id, HTMLElement), id !== step);
    byId(view, HTMLElement).dataset['step'] = step;
    if (!isNew) return;
    scrollTo(0, 0);
    if (!shown.classList.contains('phone')) return;
    shown.classList.add('phase-fly-up');
    shown.addEventListener(
        'animationend',
        () => {
            shown.classList.remove('phase-fly-up');
        },
        { once: true }
    );
}

export function showHostStep(step: HostStep): void {
    showStep('host-view', HOST_STEPS, step);
}

export function showPlayerStep(step: PlayerStep): void {
    showStep('player-view', PLAYER_STEPS, step);
}
