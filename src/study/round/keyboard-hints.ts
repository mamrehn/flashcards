/** The list of keys, behind "Tasten ?" in the header. */
import { byId, isHidden, onClick, setHidden } from '../../shared/dom.ts';
import { browserStorage } from '../../shared/storage.ts';

const area = byId('keyboard-hints', HTMLElement);
const toggle = byId('keyboard-hints-toggle', HTMLButtonElement);
const panel = byId('keyboard-hints-panel', HTMLElement);

const POINTED_AT_KEY = 'keyboardHintsShown';

export class KeyboardHints {
    #wasPointedAt = browserStorage.read(POINTED_AT_KEY) !== null;

    constructor() {
        onClick(toggle, () => {
            this.toggle();
        });
        // The panel lies over the card: any click elsewhere closes it, and Escape too.
        document.addEventListener('click', ({ target }) => {
            if (target instanceof Node && !area.contains(target)) this.#setOpen(false);
        });
        document.addEventListener('keydown', ({ key }) => {
            if (key === 'Escape') this.#setOpen(false);
        });
    }

    /**
     * Whether the keys still have to be pointed at: once, to people with a
     * mouse and thus a keyboard.
     */
    get isDue(): boolean {
        return !this.#wasPointedAt && matchMedia('(hover: hover) and (pointer: fine)').matches;
    }

    toggle(): void {
        this.#setOpen(isHidden(panel));
    }

    /** Two pulses at the edge of the view: opening the panel would cover the card. */
    point(): void {
        this.#wasPointedAt = true;
        browserStorage.write(POINTED_AT_KEY, '1');
        toggle.classList.add('pulse');
        toggle.addEventListener(
            'animationend',
            () => {
                this.stopPointing();
            },
            { once: true }
        );
    }

    stopPointing(): void {
        toggle.classList.remove('pulse');
    }

    #setOpen(isOpen: boolean): void {
        setHidden(panel, !isOpen);
        toggle.setAttribute('aria-expanded', String(isOpen));
    }
}
