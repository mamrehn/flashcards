/**
 * The door of the room. When it is locked, everybody the relay knows still
 * comes back in by themselves; only devices without a session knock. The host
 * lets them in as new, turns them away, or puts them back on the seat of
 * someone who dropped out: it keeps its name and its vote, so nobody gets a
 * second ballot.
 */
import type { ClientMessage } from '../../../server/src/protocol.ts';
import { byId, make, makeButton, onClick, setHidden } from '../../shared/dom.ts';
import { icon } from '../../shared/icons.ts';
import { nameKey, type Voter } from './roster.ts';

const elements = {
    lock: byId('room-lock-btn', HTMLButtonElement),
    knocks: byId('knock-panel', HTMLElement),
    knockList: byId('knock-list', HTMLElement),
};

export interface Knock {
    readonly requestId: string;
    readonly name: string;
}

/** What the host has decided about the door, as a message to the relay. */
type DoorMessage = Extract<ClientMessage, { type: 'set_room_lock' | 'resolve_join' }>;

export class Door {
    readonly #onDecision: (message: DoorMessage) => void;
    readonly #knocks = new Map<string, Knock>();
    #isLocked = false;
    #freeSeats: readonly Voter[] = [];

    constructor(onDecision: (message: DoorMessage) => void) {
        this.#onDecision = onDecision;
        onClick(elements.lock, () => {
            onDecision({ type: 'set_room_lock', locked: !this.#isLocked });
        });
    }

    get isLocked(): boolean {
        return this.#isLocked;
    }

    set isLocked(isLocked: boolean) {
        this.#isLocked = isLocked;
        this.#render();
    }

    /** The seats of those who dropped out. */
    set freeSeats(seats: readonly Voter[]) {
        this.#freeSeats = seats;
        this.#render();
    }

    add(knock: Knock): void {
        this.#knocks.set(knock.requestId, knock);
        this.#render();
    }

    remove(requestId: string): void {
        this.#knocks.delete(requestId);
        this.#render();
    }

    /** Takes over what the relay knows. */
    reset(isLocked = false, knocks: readonly Knock[] = []): void {
        this.#knocks.clear();
        for (const knock of knocks) this.#knocks.set(knock.requestId, knock);
        this.isLocked = isLocked;
    }

    #render(): void {
        const isLocked = this.#isLocked;
        elements.lock.replaceChildren(
            icon(isLocked ? 'lock' : 'unlock', 24),
            make('span', 'room-lock-text', isLocked ? 'Raum gesperrt' : 'Raum offen')
        );
        elements.lock.setAttribute('aria-pressed', String(isLocked));
        elements.lock.classList.toggle('locked', isLocked);
        elements.lock.title = isLocked
            ? 'Raum gesperrt: Neue Geräte müssen anklopfen. Tippen zum Öffnen (lässt Wartende herein).'
            : 'Raum offen. Tippen zum Sperren: Neue Geräte müssen dann anklopfen.';
        setHidden(elements.knocks, this.#knocks.size === 0);
        const items = Array.from(this.#knocks.values(), (knock) => this.#knockItem(knock));
        elements.knockList.replaceChildren(...items);
    }

    #knockItem(knock: Knock): HTMLLIElement {
        const { requestId, name } = knock;
        const admit = makeButton('push-quiet knock-admit', ['Neu hereinlassen'], () => {
            this.#onDecision({ type: 'resolve_join', requestId, decision: 'admit' });
        });
        const deny = makeButton('push-quiet knock-deny', ['Ablehnen'], () => {
            this.#onDecision({ type: 'resolve_join', requestId, decision: 'deny' });
        });
        const actions = make('div', 'knock-actions', admit, deny);
        if (this.#freeSeats.length > 0) actions.prepend(this.#seatChoice(knock));
        return make('li', 'knock-item', make('span', 'knock-name', name), actions);
    }

    #seatChoice({ requestId, name }: Knock): HTMLSelectElement {
        const isNamesake = (seat: Voter): boolean => nameKey(seat.name) === nameKey(name);
        const seats = [
            ...this.#freeSeats.filter((seat) => isNamesake(seat)),
            ...this.#freeSeats.filter((seat) => !isNamesake(seat)),
        ];
        const select = make('select', 'knock-seat', new Option('Zurück auf den Platz von …', ''));
        select.append(...seats.map((seat) => new Option(seat.name, seat.id)));
        select.setAttribute('aria-label', `Platz für ${name} wählen`);
        select.addEventListener('change', () => {
            const { value: sessionId } = select;
            if (!sessionId) return;
            this.#onDecision({ type: 'resolve_join', requestId, decision: 'assign', sessionId });
        });
        return select;
    }
}
