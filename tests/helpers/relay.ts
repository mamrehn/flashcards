/**
 * Test harness for the relay: starts it on a free port and wraps `ws` clients
 * with a small "wait for message type" API.
 */
export { default as assert } from 'node:assert/strict';
import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Readable } from 'node:stream';
export { setTimeout as sleep } from 'node:timers/promises';
import type { WebSocket as WebSocketClass } from 'ws';
import type {
    ClientMessage,
    ErrorMessage,
    JoinedMessage,
    ServerMessage,
} from '../../server/src/protocol.ts';

const SERVER_DIR = path.join(import.meta.dirname, '..', '..', 'server');
const ORIGIN = 'http://localhost:1234';
const START_TIMEOUT_MS = 10_000;
const MESSAGE_TIMEOUT_MS = 2000;

// `ws` belongs to the server and is installed there.
const WebSocket = createRequire(path.join(SERVER_DIR, 'package.json'))(
    'ws'
) as typeof WebSocketClass;

type RelayProcess = ChildProcessByStdio<null, Readable, Readable>;

export interface RunningRelay {
    readonly process: RelayProcess;
    readonly port: number;
}

/** @param port - 0 for any free port */
export async function startRelay(
    port = 0,
    environment: Readonly<Record<string, string>> = {}
): Promise<RunningRelay> {
    const relay = spawn(process.execPath, ['src/main.ts'], {
        cwd: SERVER_DIR,
        env: { ...process.env, PORT: String(port), ...environment },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => relay.kill('SIGKILL'), START_TIMEOUT_MS);
    relay.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    try {
        const lines = relay.stdout.iterator({ destroyOnReturn: false });
        for await (const chunk of lines) {
            output += String(chunk);
            const boundPort = /listening on port (\d+)/.exec(output)?.[1];
            if (!boundPort) continue;
            relay.stdout.resume();
            return { process: relay, port: Number(boundPort) };
        }
    } finally {
        clearTimeout(timer);
    }
    throw new Error(`relay did not start: ${output}`);
}

export async function stopRelay(
    { process: relay }: RunningRelay,
    signal: NodeJS.Signals = 'SIGKILL'
): Promise<void> {
    if (relay.exitCode !== null || relay.signalCode !== null) return;
    const exited = once(relay, 'exit');
    relay.kill(signal);
    await exited;
}

type MessageOf<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

interface Waiter {
    readonly type: ServerMessage['type'];
    readonly resolve: (message: ServerMessage) => void;
}

/** One device in the class, as far as the relay can tell. */
export class RelayClient {
    readonly #socket: InstanceType<typeof WebSocket>;
    readonly #received: ServerMessage[] = [];
    readonly #unread: ServerMessage[] = [];
    readonly #waiters: Waiter[] = [];
    closeCode: number | null = null;

    private constructor(socket: InstanceType<typeof WebSocket>) {
        this.#socket = socket;
        socket.on('message', (data: Buffer) => {
            this.#receive(JSON.parse(data.toString()) as ServerMessage);
        });
        socket.on('close', (code) => (this.closeCode = code));
        socket.on('error', () => {
            /* the test sees the closed socket */
        });
    }

    static async connect({ port }: RunningRelay): Promise<RelayClient> {
        const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
        const client = new RelayClient(socket);
        await once(socket, 'open');
        return client;
    }

    get isOpen(): boolean {
        return this.#socket.readyState === WebSocket.OPEN;
    }

    send(message: ClientMessage): void {
        this.sendRaw(message);
    }

    /** Anything at all, also what the types forbid. Text goes out as it is. */
    sendRaw(message: unknown): void {
        this.#socket.send(typeof message === 'string' ? message : JSON.stringify(message));
    }

    /** The next message of this type, also one that is already there and was not read yet. */
    async next<T extends ServerMessage['type']>(type: T): Promise<MessageOf<T>> {
        const index = this.#unread.findIndex((message) => message.type === type);
        if (index !== -1) return this.#unread.splice(index, 1)[0] as MessageOf<T>;
        const { promise, resolve, reject } = Promise.withResolvers<ServerMessage>();
        this.#waiters.push({ type, resolve });
        const timer = setTimeout(() => {
            reject(new Error(`timed out waiting for "${type}"`));
        }, MESSAGE_TIMEOUT_MS);
        try {
            return (await promise) as MessageOf<T>;
        } finally {
            clearTimeout(timer);
        }
    }

    async nextErrorCode(): Promise<ErrorMessage['code']> {
        const { code } = await this.next('error');
        return code;
    }

    /** Every message of this type so far. */
    all<T extends ServerMessage['type']>(type: T): MessageOf<T>[] {
        return this.#received.filter((message): message is MessageOf<T> => message.type === type);
    }

    close(): void {
        this.#socket.close();
    }

    #receive(message: ServerMessage): void {
        this.#received.push(message);
        const index = this.#waiters.findIndex(({ type }) => type === message.type);
        if (index === -1) this.#unread.push(message);
        else this.#waiters.splice(index, 1)[0]?.resolve(message);
    }
}

export interface HostedRoom {
    readonly host: RelayClient;
    readonly roomId: string;
    readonly sessionId: string;
}

export async function hostRoom(relay: RunningRelay): Promise<HostedRoom> {
    const host = await RelayClient.connect(relay);
    host.send({ type: 'create_room' });
    const { roomId, sessionId } = await host.next('room_created');
    return { host, roomId, sessionId };
}

/** Joins as a new player, named Anna unless told otherwise. */
export async function joinRoom(
    relay: RunningRelay,
    roomCode: string,
    extra: Omit<Extract<ClientMessage, { type: 'join' }>, 'type' | 'roomCode'> = {}
): Promise<{ readonly player: RelayClient; readonly joined: JoinedMessage }> {
    const player = await RelayClient.connect(relay);
    player.send({ type: 'join', roomCode, playerName: 'Anna', ...extra });
    return { player, joined: await player.next('joined') };
}
