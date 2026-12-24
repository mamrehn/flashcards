/** Room code and name, before joining. */
import { byId, onClick } from '../../shared/dom.ts';
import { sanitizePlayerName } from '../../shared/player-name.ts';
import { showMessage } from '../../shared/toast.ts';

const elements = {
    code: byId('room-code-input', HTMLInputElement),
    name: byId('player-name-input', HTMLInputElement),
    join: byId('join-btn', HTMLButtonElement),
};

const MIN_CODE_LENGTH = 3;

export interface JoinRequest {
    readonly roomId: string;
    readonly name: string;
}

export class JoinForm {
    readonly #onJoin: (request: JoinRequest) => Promise<void>;
    #isJoining = false;

    constructor(onJoin: (request: JoinRequest) => Promise<void>) {
        this.#onJoin = onJoin;
        onClick(elements.join, () => this.#submit());
        elements.code.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            // "Weiter" on the phone's keyboard goes on to the name first.
            if (elements.name.value.trim()) {
                void this.#submit();
                return;
            }
            event.preventDefault();
            elements.name.focus();
        });
        elements.name.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') void this.#submit();
        });
    }

    /** @param roomId - from the address of an invitation */
    open(roomId: string): void {
        if (roomId) elements.code.value = roomId;
        elements.name.focus();
    }

    #read(): JoinRequest | null {
        const roomId = elements.code.value.replaceAll(/\s/g, '').toUpperCase();
        if (roomId.length < MIN_CODE_LENGTH) {
            showMessage('Bitte gib einen gültigen Raum-Code ein.', 'error');
            return null;
        }
        const typed = elements.name.value.trim();
        const name = sanitizePlayerName(typed);
        if (name) return { roomId, name };
        showMessage(
            typed
                ? 'Bitte gib einen Namen aus Buchstaben oder Ziffern ein – Emojis sind nicht erlaubt.'
                : 'Bitte gib einen Namen ein.',
            'error'
        );
        return null;
    }

    /**
     * Once at a time: while the relay wakes up, people tap again. A second join
     * would be a second person with the same name, on the ballot and at the vote.
     */
    async #submit(): Promise<void> {
        if (this.#isJoining) return;
        const request = this.#read();
        if (!request) return;
        this.#isJoining = true;
        elements.join.disabled = true;
        await this.#onJoin(request);
        this.#isJoining = false;
        elements.join.disabled = false;
    }
}
