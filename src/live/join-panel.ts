/** The way into the room on the board: QR code, address and code, on a tap also enlarged. */
import { byId, isHidden, make, onClick, setHidden } from '../shared/dom.ts';

const elements = {
    qrCode: byId('qrcode', HTMLElement),
    link: byId('join-link', HTMLAnchorElement),
    code: byId('room-id', HTMLElement),
    enlarged: byId('qr-modal-overlay', HTMLElement),
    close: byId('qr-modal-close', HTMLButtonElement),
    largeQrCode: byId('large-qrcode', HTMLElement),
    largeLink: byId('join-link-modal', HTMLAnchorElement),
    largeCode: byId('modal-room-id', HTMLElement),
};

/** Drawn large and sized by CSS, so the codes stay sharp on a projector. */
const SIZE = 480;
const LARGE_SIZE = 600;

interface JoinPanelOptions {
    /** The parameter of the address that carries the room. */
    readonly parameter: string;
    /** Short enough to type from the board; leads to the same page. */
    readonly shortAddress: string;
}

/** "AB 12": easier to read from the board and to type. */
function spaced(roomId: string): string {
    return `${roomId.slice(0, 2)} ${roomId.slice(2)}`;
}

function drawQrCode(target: HTMLElement, url: string, size: number): void {
    target.replaceChildren();
    try {
        const { QRCode } = globalThis;
        if (!QRCode) throw new Error('library not loaded');
        // Draws into the target as soon as it is made.
        new QRCode(target, {
            text: url,
            width: size,
            height: size,
            correctLevel: QRCode.CorrectLevel.H,
        });
    } catch (error) {
        console.error('Could not draw the QR code:', error);
        target.replaceChildren(make('p', 'qr-error', `Kein QR-Code möglich. Adresse: ${url}`));
    }
}

export class JoinPanel {
    readonly #options: JoinPanelOptions;

    constructor(options: JoinPanelOptions) {
        this.#options = options;
        onClick(elements.qrCode, () => {
            this.#enlarge();
        });
        elements.qrCode.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            this.#enlarge();
        });
        onClick(elements.close, () => {
            this.#shrink();
        });
        elements.enlarged.addEventListener('click', (event) => {
            if (event.target === elements.enlarged) this.#shrink();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || isHidden(elements.enlarged)) return;
            this.#shrink();
            elements.qrCode.focus();
        });
    }

    show(roomId: string): void {
        const { parameter, shortAddress } = this.#options;
        const url = `${location.origin}${location.pathname}?${parameter}=${encodeURIComponent(roomId)}`;
        for (const code of [elements.code, elements.largeCode]) {
            code.textContent = spaced(roomId);
        }
        for (const link of [elements.link, elements.largeLink]) {
            link.href = url;
            link.textContent = shortAddress;
        }
        drawQrCode(elements.qrCode, url, SIZE);
        drawQrCode(elements.largeQrCode, url, LARGE_SIZE);
    }

    #enlarge(): void {
        setHidden(elements.enlarged, false);
        elements.close.focus();
    }

    #shrink(): void {
        setHidden(elements.enlarged, true);
    }
}
