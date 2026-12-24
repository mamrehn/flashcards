/** Room code and name, before joining. */
import { byId, onClick } from '../../shared/dom.ts';
import { sanitizePlayerName } from '../../shared/player-name.ts';
import { showMessage } from '../../shared/toast.ts';
import type { Seat } from './seats.ts';

const elements = {
    form: byId('join-form', HTMLElement),
    code: byId('room-code-input', HTMLInputElement),
    name: byId('player-name-input', HTMLInputElement),
    join: byId('join-btn', HTMLButtonElement),
};

/** Without 0/O and 1/I, which are easily mixed up. */
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** For those who type no name: "Spieler 7KQX". */
function namelessPlayer(): string {
    const chars = Array.from({ length: 4 }, () =>
        CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length))
    );
    return `Spieler ${chars.join('')}`;
}

function readForm(): Seat | null {
    const roomId = elements.code.value.replaceAll(/\s/g, '').toUpperCase();
    if (!roomId) {
        showMessage('Bitte gib einen Raum-Code ein.', 'error');
        return null;
    }
    const typed = elements.name.value.trim();
    const name = sanitizePlayerName(typed);
    if (typed && !name) {
        showMessage(
            'Bitte gib einen Namen aus Buchstaben oder Ziffern ein – Emojis gehen nur als Avatar.',
            'error'
        );
        return null;
    }
    return { roomId, name: name || namelessPlayer() };
}

export class JoinForm {
    constructor(onJoin: (seat: Seat) => void) {
        const submit = (): void => {
            const seat = readForm();
            if (seat) onJoin(seat);
        };
        onClick(elements.join, submit);
        // "Weiter" and "Los" on the keyboard of the phone.
        elements.code.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            elements.name.focus();
        });
        elements.name.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            // A key that is held down must not join a second time.
            if (!event.repeat) submit();
        });
    }

    /** @param roomId - from the address of an invitation, or '' */
    open(roomId: string): void {
        elements.code.value = roomId;
        elements.name.value = '';
        if (roomId) elements.name.focus();
    }
}
