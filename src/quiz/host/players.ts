/**
 * Who plays, and what they have answered and earned. Those who drop out keep
 * their seat. The points are counted here, on the side of the host: the relay
 * only has the ones of the last results it was sent.
 *
 * @pure
 */
import type { HostPlayerState, Place } from '../../../server/src/protocol.ts';
import { competitionRanks } from '../scoring.ts';

export interface Player {
    readonly id: string;
    readonly name: string;
    /** '' while it is not known. */
    readonly avatar: string;
    readonly score: number;
    readonly isConnected: boolean;
    /** The answer to the current question; null until there is one. */
    readonly answer: readonly number[] | null;
    /** Null when nobody knows how long it took. */
    readonly secondsTaken: number | null;
    /** How much of the last question was right, from 0 to 1. */
    readonly share: number;
    /** After the last question. */
    readonly place: Place | null;
}

export interface RankedPlayer extends Player {
    readonly rank: number;
}

/** What the relay tells about someone who comes in. */
type Arrival = Pick<Player, 'name' | 'avatar' | 'score'> & { readonly sessionId: string };

function newPlayer({ sessionId, name, avatar, score }: Arrival): Player {
    return {
        id: sessionId,
        name,
        avatar,
        score,
        isConnected: true,
        answer: null,
        secondsTaken: null,
        share: 0,
        place: null,
    };
}

export class Players {
    readonly #players = new Map<string, Player>();

    get all(): Player[] {
        return [...this.#players.values()];
    }

    get connected(): Player[] {
        return this.all.filter(({ isConnected }) => isConnected);
    }

    /** Who could answer the question: all who are here, and those who did and left. */
    get involved(): Player[] {
        return this.all.filter(({ answer, isConnected }) => isConnected || answer !== null);
    }

    get answerCount(): number {
        return this.all.filter(({ answer }) => answer !== null).length;
    }

    /**
     * Whether nobody is left to wait for. A mere count would be wrong: someone
     * who answers and leaves would stand in for someone who is still thinking.
     */
    get haveAllAnswered(): boolean {
        const { connected } = this;
        return connected.length > 0 && connected.every(({ answer }) => answer !== null);
    }

    /** Best first; equal points, equal place. */
    get ranking(): RankedPlayer[] {
        const sorted = this.all.toSorted((a, b) => b.score - a.score);
        const ranks = competitionRanks(sorted.map(({ score }) => score));
        return sorted.map((player, index) => ({ ...player, rank: ranks[index] ?? 0 }));
    }

    find(id: string): Player | undefined {
        return this.#players.get(id);
    }

    /** Someone comes in or comes back. */
    enter(arrival: Arrival): void {
        const { sessionId: id, name, avatar } = arrival;
        const known = this.find(id);
        this.#players.set(
            id,
            known
                ? { ...known, name, avatar: avatar || known.avatar, isConnected: true }
                : newPlayer(arrival)
        );
    }

    leave(id: string): void {
        this.change(id, { isConnected: false });
    }

    change(id: string, changes: Partial<Omit<Player, 'id'>>): void {
        const player = this.find(id);
        if (player) this.#players.set(id, { ...player, ...changes });
    }

    /**
     * Catches up with the relay after a dropout of the host.
     * @param isAsking - whether the answers it has belong to the current question
     */
    catchUp(states: readonly HostPlayerState[], isAsking: boolean): void {
        for (const { isConnected, currentAnswer, ...arrival } of states) {
            this.enter(arrival);
            this.change(arrival.sessionId, { isConnected });
            // How long it took is not known: right answers count without a bonus.
            if (isAsking && currentAnswer) this.takeAnswer(arrival.sessionId, currentAnswer, null);
        }
    }

    /** Before a question: nobody has answered. */
    forgetAnswers(): void {
        for (const { id } of this.all) this.change(id, { answer: null, secondsTaken: null });
    }

    /** The first answer counts. */
    takeAnswer(id: string, answer: readonly number[], secondsTaken: number | null): void {
        if (this.find(id)?.answer === null) this.change(id, { answer, secondsTaken });
    }

    /** After a question: everyone's new place, and how far they moved up. */
    updatePlaces(): void {
        for (const { id, rank, place } of this.ranking) {
            this.change(id, { place: { rank, up: place ? Math.max(0, place.rank - rank) : 0 } });
        }
    }
}
