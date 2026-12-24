/**
 * What a live page shows first, depending on its address and on what this
 * browser remembers.
 *
 * @pure
 */
import type { LiveSession } from './session-store.ts';

export type StartingPoint =
    /** A reload in the middle of a session: right back to the seat. */
    | { readonly kind: 'resume'; readonly session: LiveSession }
    /** `forgetsSession`: the invitation leads to another room than the last one. */
    | { readonly kind: 'join'; readonly roomId: string; readonly forgetsSession: boolean }
    /**
     * The first screen. A host stays here as well, with a button to go on:
     * coming back by itself would block the way to a new session.
     */
    | { readonly kind: 'choose' };

/**
 * An invitation to another room counts more than the seat a player had before:
 * whoever opens it wants to go there. The browser of the host may join its own
 * room, to try out the link, and stays its host.
 */
export function findStartingPoint(
    session: LiveSession | null,
    roomInAddress: string | null
): StartingPoint {
    const roomId = (roomInAddress ?? '').toUpperCase();
    const seat = session?.role === 'player' ? session : null;
    const leadsElsewhere = roomId !== '' && seat?.roomId.toUpperCase() !== roomId;
    if (seat && !leadsElsewhere) return { kind: 'resume', session: seat };
    return roomId ? { kind: 'join', roomId, forgetsSession: seat !== null } : { kind: 'choose' };
}
