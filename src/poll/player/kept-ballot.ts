/**
 * The running question and what is chosen so far, kept in this tab only: the
 * vote is secret. A phone that drops out or reloads finds its choice again,
 * sent or not, and the result still knows which question it answers.
 */
import { isPlainObject } from '../../shared/json.ts';
import { tabStorage } from '../../shared/storage.ts';
import { type PollMeta, toPollMeta } from '../poll-meta.ts';
import type { Choice } from './ballot.ts';

const KEY = 'poll_last_picks';

/** What the result needs to know about the question. */
export interface AnsweredQuestion {
    readonly question: string;
    readonly meta: PollMeta;
    readonly isSent: boolean;
    readonly chosen: readonly Choice[];
}

interface KeptBallot extends AnsweredQuestion {
    /** The result is out: the same question asked again starts empty. */
    readonly isDone: boolean;
}

function toChoice(value: unknown): Choice | null {
    if (!Array.isArray(value)) return null;
    const [index, label] = value as unknown[];
    return typeof index === 'number' && typeof label === 'string' ? { index, label } : null;
}

export function keepBallot(roomId: string, ballot: AnsweredQuestion, isDone = false): void {
    const { question, meta, isSent, chosen } = ballot;
    const picks = chosen.map(({ index, label }) => [index, label]);
    tabStorage.writeJson(KEY, { roomId, question, meta, isSent, isDone, picks });
}

/** @returns what this tab has kept from this room */
export function loadKeptBallot(roomId: string): KeptBallot | null {
    const kept = tabStorage.readJson(KEY);
    if (!isPlainObject(kept) || kept['roomId'] !== roomId) return null;
    const { question, isSent, isDone, picks } = kept;
    const meta = toPollMeta(kept['meta']);
    if (!meta || typeof question !== 'string' || !Array.isArray(picks)) return null;
    const chosen = picks.map((pick) => toChoice(pick)).filter((choice) => choice !== null);
    return { question, meta, isSent: isSent === true, isDone: isDone === true, chosen };
}

export function forgetBallot(): void {
    tabStorage.remove(KEY);
}
