/** Does something at most once in this time, so a double tap counts as one. */
export function throttled(action: () => unknown, ms: number): () => void {
    let blockedUntil = 0;
    return () => {
        const now = performance.now();
        if (now < blockedUntil) return;
        blockedUntil = now + ms;
        void action();
    };
}
