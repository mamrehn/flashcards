/** From this distance on a press is a drag, not a tap. */
const SLOP_PX = 8;
const MOUSE_SLOP_PX = 4;
/** Held this long, a finger lifts a tile without moving. */
const HOLD_MS = 220;
/** Near the edge of the window the page scrolls along. */
const EDGE_PX = 64;
const EDGE_SPEED = 1 / 6;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Drag {
    readonly tile: HTMLElement;
    readonly pointerId: number;
    readonly isTouch: boolean;
    readonly start: Point;
    last: Point;
    hasMoved: boolean;
    /** The copy that follows the pointer; null until the tile is lifted. */
    ghost: HTMLElement | null;
    target: HTMLElement | null;
}

export interface TileDragOptions {
    /** Where the tiles lie. */
    readonly table: HTMLElement;
    readonly tileSelector: string;
    /** Whether a lifted tile may be dropped on another one. */
    readonly canDrop: (tile: HTMLElement, target: HTMLElement) => boolean;
    readonly onDrop: (tile: HTMLElement, target: HTMLElement) => void;
}

const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
const preventDefault = (event: Event): void => {
    if (event.cancelable) event.preventDefault();
};

/** What scrolls the table, or else the page. */
function scrollerOf(element: HTMLElement): Element {
    let node: HTMLElement | null = element;
    while (node && node !== document.body) {
        const isScrollable = /auto|scroll/.test(getComputedStyle(node).overflowY);
        if (isScrollable && node.scrollHeight > node.clientHeight + 1) return node;
        node = node.parentElement;
    }
    return document.scrollingElement ?? document.documentElement;
}

/**
 * Drags a tile onto another one, by finger or mouse. A plain tap stays a click.
 *
 * Tiles have `touch-action: pan-y`: a vertical swipe scrolls the page, while a
 * horizontal one (towards the other column) or a short hold lifts the tile.
 */
export class TileDrag {
    readonly #options: TileDragOptions;
    #drag: Drag | null = null;
    #holdTimer: ReturnType<typeof setTimeout> | undefined;
    #frame = 0;
    /** Aborted when the tile is let go. */
    #lifted = new AbortController();
    /** After a drop the browser may still send a click to the lifted tile. */
    #isClickIgnored = false;

    constructor(options: TileDragOptions) {
        this.#options = options;
        const { table } = options;
        table.addEventListener('pointerdown', (event) => {
            this.#press(event);
        });
        table.addEventListener('pointermove', (event) => {
            this.#move(event);
        });
        table.addEventListener('pointerup', (event) => {
            this.#release(event);
        });
        table.addEventListener('pointercancel', ({ pointerId }) => {
            if (this.#drag?.pointerId === pointerId) this.cancel();
        });
        const ignoreClick = (event: Event): void => {
            if (this.#isClickIgnored || this.isLifted) event.stopImmediatePropagation();
        };
        table.addEventListener('click', ignoreClick, { capture: true });
    }

    /** Whether a tile is pressed or lifted. */
    get isActive(): boolean {
        return this.#drag !== null;
    }

    get isLifted(): boolean {
        return this.#drag?.ghost !== null && this.#drag?.ghost !== undefined;
    }

    cancel(): void {
        const drag = this.#drag;
        this.#drag = null;
        this.#lifted.abort();
        clearTimeout(this.#holdTimer);
        cancelAnimationFrame(this.#frame);
        if (!drag) return;
        drag.ghost?.remove();
        drag.tile.classList.remove('dragging');
        drag.target?.classList.remove('drop-target');
        if (drag.tile.hasPointerCapture(drag.pointerId)) {
            drag.tile.releasePointerCapture(drag.pointerId);
        }
    }

    #press(event: PointerEvent): void {
        const { target, isPrimary, pointerType, button, pointerId } = event;
        if (this.#drag || !isPrimary || (pointerType === 'mouse' && button !== 0)) return;
        const tile = this.#tileAt(target);
        if (!tile) return;
        const start = pointOf(event);
        const isTouch = pointerType === 'touch';
        this.#drag = {
            tile,
            pointerId,
            isTouch,
            start,
            last: start,
            hasMoved: false,
            ghost: null,
            target: null,
        };
        if (isTouch) {
            this.#holdTimer = setTimeout(() => {
                if (this.#drag && !this.isLifted) this.#lift(this.#drag);
            }, HOLD_MS);
        }
        try {
            tile.setPointerCapture(pointerId);
        } catch {
            /* made-up events, as in tests, have no pointer to capture */
        }
    }

    #tileAt(target: EventTarget | null): HTMLElement | null {
        const { table, tileSelector } = this.#options;
        const tile = target instanceof Element ? target.closest<HTMLElement>(tileSelector) : null;
        return table.contains(tile) ? tile : null;
    }

    #move(event: PointerEvent): void {
        const drag = this.#drag;
        if (drag?.pointerId !== event.pointerId) return;
        drag.last = pointOf(event);
        const x = Math.abs(drag.last.x - drag.start.x);
        const y = Math.abs(drag.last.y - drag.start.y);
        if (Math.hypot(x, y) > SLOP_PX) drag.hasMoved = true;
        if (drag.ghost) {
            this.#follow(drag, drag.ghost);
        } else if (drag.isTouch ? x > SLOP_PX && x > y : Math.hypot(x, y) > MOUSE_SLOP_PX) {
            this.#lift(drag);
        } else if (drag.isTouch && y > SLOP_PX && y > x) {
            this.cancel(); // this finger scrolls
        }
    }

    #release({ pointerId }: PointerEvent): void {
        const drag = this.#drag;
        if (drag?.pointerId !== pointerId) return;
        const isDropped = this.isLifted;
        this.cancel();
        if (isDropped && drag.hasMoved) {
            this.#isClickIgnored = true;
            setTimeout(() => {
                this.#isClickIgnored = false;
            }, 0);
        }
        if (isDropped && drag.target) this.#options.onDrop(drag.tile, drag.target);
    }

    #lift(drag: Drag): void {
        clearTimeout(this.#holdTimer);
        const { left, top, width } = drag.tile.getBoundingClientRect();
        const ghost = drag.tile.cloneNode(true);
        if (!(ghost instanceof HTMLElement)) return;
        ghost.classList.remove('selected');
        ghost.classList.add('matching-drag-ghost');
        Object.assign(ghost.style, { width: `${width}px`, left: `${left}px`, top: `${top}px` });
        ghost.setAttribute('aria-hidden', 'true');
        document.body.append(ghost);
        drag.ghost = ghost;
        drag.tile.classList.add('dragging');
        if ('vibrate' in navigator) navigator.vibrate(15);
        this.#holdPageStill();

        this.#follow(drag, ghost);
        const scroller = scrollerOf(this.#options.table);
        const scrollOn = (): void => {
            this.#scrollAtEdge(drag, ghost, scroller);
            this.#frame = requestAnimationFrame(scrollOn);
        };
        this.#frame = requestAnimationFrame(scrollOn);
    }

    /** A lifted tile moves with the finger, the page does not. */
    #holdPageStill(): void {
        this.#lifted = new AbortController();
        const { signal } = this.#lifted;
        document.addEventListener('touchmove', preventDefault, { passive: false, signal });
        document.addEventListener('contextmenu', preventDefault, { capture: true, signal });
    }

    #follow(drag: Drag, ghost: HTMLElement): void {
        const { tile, start, last } = drag;
        ghost.style.transform = `translate(${last.x - start.x}px, ${last.y - start.y}px) scale(1.05)`;
        const under = this.#tileAt(document.elementFromPoint(last.x, last.y));
        const target = under && this.#options.canDrop(tile, under) ? under : null;
        if (target === drag.target) return;
        drag.target?.classList.remove('drop-target');
        target?.classList.add('drop-target');
        drag.target = target;
    }

    /** Tiles outside the window have to be in reach on a small phone. */
    #scrollAtEdge(drag: Drag, ghost: HTMLElement, scroller: Element): void {
        const { y } = drag.last;
        const above = Math.max(0, EDGE_PX - y);
        const below = Math.max(0, y - (innerHeight - EDGE_PX));
        if (above === 0 && below === 0) return;
        const before = scroller.scrollTop;
        scroller.scrollTop += Math.ceil(below * EDGE_SPEED) - Math.ceil(above * EDGE_SPEED);
        if (scroller.scrollTop !== before) this.#follow(drag, ghost);
    }
}
