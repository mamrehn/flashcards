import { randomInt } from 'node:crypto';
import type { Connection } from './connection.ts';
import { MusicVote } from './music-vote.ts';
import type {
    HostPlayerState,
    JoinRequest,
    LeaderboardEntry,
    Place,
    QuestionPayload,
    RoomPhase,
    ServerMessage,
    TeamResult,
} from './protocol.ts';

export interface Player {
    name: string;
    avatar: string;
    score: number;
    place: Place | null;
    connection: Connection | null;
    hasAnswered: boolean;
    /** Null for anonymous questions, too: the vote is nobody's business. */
    currentAnswer: number[] | null;
}

export interface Knock {
    readonly connection: Connection;
    readonly name: string;
    readonly avatar: string;
}

interface FinalSnapshot {
    readonly correct: number[];
    readonly leaderboard: LeaderboardEntry[] | null;
    readonly team: TeamResult | null;
    readonly questionIndex: number;
}

/** The question the players see right now. */
export class RunningQuestion {
    /**
     * Ballots of an anonymous question, without any link to the voter. They are
     * only handed to the host, shuffled, on collect.
     */
    readonly ballots: number[][] = [];
    readonly payload: QuestionPayload;
    readonly #startedAt = Date.now();

    constructor(payload: QuestionPayload) {
        this.payload = payload;
    }

    /** Measured here for fair scoring. */
    elapsedMs(now = Date.now()): number {
        return now - this.#startedAt;
    }

    /**
     * Null for an untimed question. Computed here so a client's clock is never
     * compared against ours.
     */
    remainingSeconds(): number | null {
        const { duration } = this.payload;
        return duration ? Math.max(0, duration - this.elapsedMs() / 1000) : null;
    }

    /** Afterwards the order of the ballots says nothing about who submitted when. */
    shuffleBallots(): void {
        for (let index = this.ballots.length - 1; index > 0; index--) {
            const other = randomInt(index + 1);
            const ballot = this.ballots[index];
            const swapped = this.ballots[other];
            if (!ballot || !swapped) continue;
            this.ballots[index] = swapped;
            this.ballots[other] = ballot;
        }
    }
}

/** A quiz or poll: one host, its players, and where the game stands. */
export class Room {
    readonly id: string;
    readonly hostSessionId: string;
    host: Connection | null;
    readonly players = new Map<string, Player>();
    /**
     * Locked rooms admit known sessions (reconnects) directly; everyone else
     * knocks and waits for the host's decision.
     */
    isLocked = false;
    readonly knocks = new Map<string, Knock>();
    categories: string[] = [];
    readonly music = new MusicVote();
    /** Lets the server replay the current state to a reconnecting player. */
    phase: RoomPhase = 'lobby';
    question: RunningQuestion | null = null;
    questionIndex = 0;
    finalSnapshot: FinalSnapshot | null = null;
    /**
     * Whether the host has triggered the podium. Players withhold the final
     * ranking until then, so phones can't spoil the reveal.
     */
    isFinalRevealed = false;
    expiryTimer: NodeJS.Timeout | undefined;
    hostGraceTimer: NodeJS.Timeout | undefined;

    constructor(id: string, hostSessionId: string, host: Connection) {
        this.id = id;
        this.hostSessionId = hostSessionId;
        this.host = host;
    }

    sendToHost(message: ServerMessage): void {
        this.host?.send(message);
    }

    sendToPlayers(message: ServerMessage): void {
        const text = JSON.stringify(message);
        for (const player of this.players.values()) player.connection?.sendText(text);
    }

    connectedPlayerCount(): number {
        let count = 0;
        for (const player of this.players.values()) if (player.connection) count++;
        return count;
    }

    /**
     * Seeds a late-joiner with the average of all scores, so somebody who comes
     * in after a few quiz questions can still credibly compete. Polls do not
     * use the score.
     */
    averageScore(): number {
        if (this.players.size === 0) return 0;
        let sum = 0;
        for (const player of this.players.values()) sum += player.score;
        return Math.round(sum / this.players.size);
    }

    /** Per-player state for the host. */
    playerStates(): HostPlayerState[] {
        return [...this.players].map(([sessionId, player]) => ({
            sessionId,
            name: player.name,
            avatar: player.avatar,
            score: player.score,
            isConnected: player.connection !== null,
            hasAnswered: player.hasAnswered,
            currentAnswer: player.hasAnswered && player.currentAnswer ? player.currentAnswer : null,
        }));
    }

    joinRequests(): JoinRequest[] {
        return [...this.knocks].map(([requestId, { name, avatar }]) => ({
            requestId,
            name,
            avatar,
        }));
    }
}
