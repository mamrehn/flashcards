/**
 * Confetti for the study app, the quiz and the start page.
 *
 * One full-screen canvas, one animation loop, simple physics: pieces are
 * launched in a cone, lose speed to air drag, then flutter down at a paper-like
 * terminal velocity while swaying and flipping (two-tone front and back). There
 * are three intensities, so the celebration matches the achievement: `pop`,
 * `celebrate` and `grand`. Does nothing when the user prefers reduced motion.
 */
import { prefersReducedMotion } from './dom.ts';
import { pickRandom, randomBetween } from './random.ts';

export interface Point {
    readonly x: number;
    readonly y: number;
}

/** A cone of pieces. */
interface Launch extends Point {
    /** In degrees: 0 is right, 90 is up. */
    readonly angle: number;
    /** Width of the cone in degrees. */
    readonly spread: number;
    /** In px per frame. */
    readonly speed: number;
    readonly count: number;
    /** Rain needs longer to fall. */
    readonly lifeScale?: number;
}

interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    readonly shape: 'paper' | 'sequin' | 'streamer';
    readonly color: string;
    readonly back: string;
    readonly isGold: boolean;
    readonly width: number;
    readonly height: number;
    rotation: number;
    readonly spin: number;
    tilt: number;
    readonly tiltSpeed: number;
    wobble: number;
    readonly wobbleSpeed: number;
    readonly sway: number;
    readonly terminal: number;
    readonly life: number;
    age: number;
}

/** Gold gets a metallic highlight. */
const GOLD = '#e8c547';
/** Curated, high-contrast on both themes. */
const PALETTE = ['#ff5d73', '#ffb627', '#4cc9f0', '#7b61ff', '#2ec4b6', '#f72585', GOLD] as const;
const MAX_PARTICLES = 700;
/** In px per frame² at 60 fps. */
const GRAVITY = 0.28;
const DRAG = 0.985;
const MAX_PIXEL_RATIO = 2;
/** The last part of a piece's life, in seconds, in which it fades. */
const FADE_S = 0.6;

/** A darker variant of a #rrggbb colour, for the back of a piece. */
function shade(hex: string): string {
    const channel = (start: number): number =>
        Math.round(Number.parseInt(hex.slice(start, start + 2), 16) * 0.78);
    return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

function pickShape(): Particle['shape'] {
    const roll = Math.random();
    if (roll > 0.86) return 'sequin';
    return roll > 0.7 ? 'streamer' : 'paper';
}

function makeParticle({ x, y, angle, spread, speed, lifeScale = 1 }: Launch): Particle {
    const direction = ((angle + randomBetween(-spread / 2, spread / 2)) * Math.PI) / 180;
    const velocity = speed * randomBetween(0.55, 1.1);
    const color = pickRandom(PALETTE);
    return {
        x,
        y,
        vx: Math.cos(direction) * velocity,
        vy: -Math.sin(direction) * velocity,
        shape: pickShape(),
        color,
        back: shade(color),
        isGold: color === GOLD,
        width: randomBetween(6, 9),
        height: randomBetween(10, 15),
        rotation: randomBetween(0, Math.PI * 2),
        spin: randomBetween(-0.12, 0.12),
        tilt: randomBetween(0, Math.PI * 2),
        tiltSpeed: randomBetween(0.08, 0.2),
        wobble: randomBetween(0, Math.PI * 2),
        wobbleSpeed: randomBetween(0.03, 0.07),
        sway: randomBetween(0.6, 1.6),
        terminal: randomBetween(1.8, 3.2),
        life: randomBetween(2.2, 3.4) * lifeScale,
        age: 0,
    };
}

/**
 * Moves a piece.
 * @param seconds - since the last frame
 * @returns whether it is still in the air
 */
function advance(particle: Particle, seconds: number): boolean {
    // Independent of the frame rate (60, 90 or 120 Hz phones).
    const frames = seconds * 60;
    const drag = DRAG ** frames;
    particle.age += seconds;
    particle.vx *= drag;
    particle.vy = Math.min(particle.vy * drag + GRAVITY * frames, particle.terminal);
    particle.wobble += particle.wobbleSpeed * frames;
    particle.tilt += particle.tiltSpeed * frames;
    particle.rotation += particle.spin * frames;
    particle.x += (particle.vx + Math.sin(particle.wobble) * particle.sway) * frames;
    particle.y += particle.vy * frames;
    return particle.age < particle.life && particle.y <= innerHeight + 40;
}

type Painter = (context: CanvasRenderingContext2D, particle: Particle, flip: number) => void;

const PAINTERS: Readonly<Record<Particle['shape'], Painter>> = {
    /** A thin curling strip. */
    streamer(context, { wobble, height, color, back }, flip) {
        context.strokeStyle = flip > 0 ? color : back;
        context.lineWidth = 2.6;
        context.lineCap = 'round';
        context.beginPath();
        context.moveTo(0, -height);
        context.quadraticCurveTo(Math.sin(wobble * 3) * 5, 0, 0, height);
        context.stroke();
    },
    sequin(context, { width, color, back }, flip) {
        context.scale(Math.abs(flip) * 0.9 + 0.1, 1);
        context.fillStyle = flip > 0 ? color : back;
        context.beginPath();
        context.arc(0, 0, width * 0.55, 0, Math.PI * 2);
        context.fill();
    },
    paper(context, { width, height, color, back, isGold }, flip) {
        context.scale(1, flip);
        context.fillStyle = flip > 0 ? color : back;
        context.fillRect(-width / 2, -height / 2, width, height);
        if (!isGold || flip <= 0.85) return;
        // Metallic glint when a gold piece faces the viewer.
        context.fillStyle = 'rgba(255, 255, 255, 0.55)';
        context.fillRect(-width / 2, -height / 2, width, height * 0.35);
    },
};

/** The overlay the pieces are drawn on. */
class Sky {
    readonly #canvas = document.createElement('canvas');
    readonly #context: CanvasRenderingContext2D;
    #pixelRatio = 1;

    constructor() {
        const context = this.#canvas.getContext('2d');
        if (!context) throw new Error('This browser draws no canvas');
        this.#context = context;
        this.#canvas.setAttribute('aria-hidden', 'true');
        this.#canvas.style.cssText =
            'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:10000';
        document.body.append(this.#canvas);
        this.#fitToViewport();
        addEventListener('resize', () => {
            this.#fitToViewport();
        });
    }

    #fitToViewport(): void {
        this.#pixelRatio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
        this.#canvas.width = Math.round(innerWidth * this.#pixelRatio);
        this.#canvas.height = Math.round(innerHeight * this.#pixelRatio);
        this.#context.setTransform(this.#pixelRatio, 0, 0, this.#pixelRatio, 0, 0);
    }

    clear(): void {
        const { width, height } = this.#canvas;
        this.#context.clearRect(0, 0, width / this.#pixelRatio, height / this.#pixelRatio);
    }

    /** @param opacity - below 1 while everything fades out */
    draw(particle: Particle, opacity: number): void {
        const fade = Math.min(1, (particle.life - particle.age) / FADE_S) * opacity;
        this.#context.globalAlpha = Math.max(0, fade);
        this.#context.save();
        this.#context.translate(particle.x, particle.y);
        this.#context.rotate(particle.rotation);
        PAINTERS[particle.shape](this.#context, particle, Math.cos(particle.tilt));
        this.#context.restore();
        this.#context.globalAlpha = 1;
    }
}

function centerOf(origin: Element | Point | null | undefined): Point {
    if (origin instanceof Element) {
        const { left, top, width, height } = origin.getBoundingClientRect();
        if (width > 0 || height > 0) return { x: left + width / 2, y: top + height / 2 };
    } else if (origin) {
        return origin;
    }
    return { x: innerWidth / 2, y: innerHeight * 0.35 };
}

/** A quick fade-out of everything, and those who wait for it. */
interface Fade {
    readonly start: number;
    readonly duration: number;
    readonly waiting: (() => void)[];
}

class Confetti {
    #sky: Sky | null = null;
    #particles: Particle[] = [];
    #isRunning = false;
    #lastTime = 0;
    #fade: Fade | null = null;

    launch(cone: Launch): void {
        if (prefersReducedMotion() || document.hidden) return;
        this.#sky ??= new Sky();
        const count = Math.min(cone.count, MAX_PARTICLES - this.#particles.length);
        for (let index = 0; index < count; index++) this.#particles.push(makeParticle(cone));
        if (this.#isRunning) return;
        this.#isRunning = true;
        this.#lastTime = performance.now();
        requestAnimationFrame(this.#drawFrame);
    }

    clear(duration: number): Promise<void> {
        if (this.#particles.length === 0) return Promise.resolve();
        this.#fade ??= {
            start: performance.now(),
            duration: Math.max(1, duration),
            waiting: [],
        };
        const { waiting } = this.#fade;
        return new Promise((resolve) => {
            waiting.push(resolve);
        });
    }

    /** Moves and draws all pieces; stops itself when none are left. */
    readonly #drawFrame = (now: number): void => {
        // Clamped, so a long gap does not throw the pieces across the screen.
        const seconds = Math.min((now - this.#lastTime) / 1000, 0.05);
        this.#lastTime = now;
        const opacity = this.#opacity(now);
        this.#particles =
            opacity === 0 ? [] : this.#particles.filter((particle) => advance(particle, seconds));
        this.#sky?.clear();
        for (const particle of this.#particles) this.#sky?.draw(particle, opacity);
        if (this.#particles.length > 0) requestAnimationFrame(this.#drawFrame);
        else this.#rest();
    };

    #opacity(now: number): number {
        return this.#fade ? Math.max(0, 1 - (now - this.#fade.start) / this.#fade.duration) : 1;
    }

    #rest(): void {
        this.#isRunning = false;
        const waiting = this.#fade?.waiting ?? [];
        this.#fade = null;
        for (const resolve of waiting) resolve();
    }
}

const confetti = new Confetti();

/** A small burst from where the success happened (a correct answer). */
export function pop(origin?: Element | Point | null): void {
    confetti.launch({
        ...centerOf(origin),
        angle: 90,
        spread: 70,
        speed: randomBetween(9, 12),
        count: Math.round(randomBetween(34, 48)),
    });
}

/** Two cannons from the bottom corners, aimed inwards. */
export function celebrate(): void {
    const speed = Math.min(22, Math.max(15, innerHeight / 42));
    const cannon = { y: innerHeight, spread: 30, speed, count: 90 };
    confetti.launch({ ...cannon, x: 0, angle: 62 });
    confetti.launch({ ...cannon, x: innerWidth, angle: 118 });
}

/** The big one: cannons, a second volley and a gentle rain from the top. */
export function grand(): void {
    celebrate();
    setTimeout(celebrate, 380);
    const width = innerWidth;
    const rain = { y: -20, angle: 270, spread: 50, speed: 2, count: 18, lifeScale: 2 };
    for (let shower = 0; shower < 6; shower++) {
        setTimeout(
            () => confetti.launch({ ...rain, x: randomBetween(0, width) }),
            700 + shower * 180
        );
    }
}

/**
 * Fades out whatever is still flying, so the next task never shares the screen
 * with it. Resolves once the screen is clear.
 */
export function clear(duration = 180): Promise<void> {
    return confetti.clear(duration);
}
