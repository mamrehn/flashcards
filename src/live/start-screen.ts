/** The first screen of a live page: lead or take part, or go back into a running room. */
import { byId, onClick, setHidden } from '../shared/dom.ts';
import type { LiveSession, Role, SessionStore } from './session-store.ts';
import { findStartingPoint } from './starting-point.ts';

const buttons = {
    host: byId('host-btn', HTMLButtonElement),
    player: byId('player-btn', HTMLButtonElement),
    resumeHost: byId('reconnect-host-btn', HTMLButtonElement),
    resumePlayer: byId('reconnect-player-btn', HTMLButtonElement),
};

interface StartScreenOptions {
    readonly store: SessionStore;
    /** The parameter of the address that carries the room, see JoinPanel. */
    readonly parameter: string;
    readonly host: {
        readonly open: () => unknown;
        readonly resume: (session: LiveSession) => unknown;
    };
    readonly player: {
        /** @param roomId - from the address, or '' */
        readonly openForm: (roomId: string) => void;
        readonly resume: (session: LiveSession) => void;
    };
}

/** Offers the way back into a room that was left without an end. */
export function offerReturn(store: SessionStore): void {
    const role = store.load()?.role;
    setHidden(buttons.resumeHost, role !== 'host');
    setHidden(buttons.resumePlayer, role !== 'player');
}

export class StartScreen {
    readonly #options: StartScreenOptions;
    readonly #roomInAddress: string | null;

    constructor(options: StartScreenOptions) {
        this.#options = options;
        const { parameter, host, player } = options;
        this.#roomInAddress = new URLSearchParams(location.search).get(parameter);
        onClick(buttons.host, () => host.open());
        // An address with a room led to the form already: by now that room is over.
        onClick(buttons.player, () => player.openForm(''));
        onClick(buttons.resumeHost, () => this.#resume('host'));
        onClick(buttons.resumePlayer, () => this.#resume('player'));
        offerReturn(options.store);
    }

    /** Goes on where the address or an earlier visit leads. */
    start(): void {
        const { store, player } = this.#options;
        const start = findStartingPoint(store.load(), this.#roomInAddress);
        if (start.kind === 'join' && start.forgetsSession) store.clear();
        offerReturn(store);
        if (start.kind === 'resume') player.resume(start.session);
        else if (start.kind === 'join') player.openForm(start.roomId);
    }

    #resume(role: Role): void {
        const { store, host, player } = this.#options;
        const session = store.load();
        if (session?.role !== role) return;
        if (role === 'host') host.resume(session);
        else player.resume(session);
    }
}
