/** Starts the relay and ends it without losing the lessons that are running. */
import { createRelay } from './relay.ts';

const DEFAULT_PORT = 8080;
/** Don't hang on sockets that never finish their close handshake. */
const MAX_SHUTDOWN_MS = 3000;

const relay = createRelay();

/**
 * Deploys and machine restarts end the process, not the lessons: clients are
 * told a restart is coming and reconnect on their own; the host then restores
 * its room (`restore_room`) with the same code and players. Fly sends SIGINT by
 * default (no `kill_signal` in fly.toml); SIGTERM covers other hosts.
 */
async function shutDown(signal: NodeJS.Signals): Promise<void> {
    console.log(`${signal} received, closing connections for restart...`);
    setTimeout(() => process.exit(0), MAX_SHUTDOWN_MS).unref();
    await relay.close();
    console.log('Server shut down gracefully');
    process.exit(0);
}

const shutdown = Promise.withResolvers<NodeJS.Signals>();
// Settles once: a second signal while closing changes nothing.
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, shutdown.resolve);

// The bound port, not the wanted one: tests start on port 0.
const port = await relay.listen(Number(process.env['PORT'] || DEFAULT_PORT));
console.log(`Quiz WebSocket server listening on port ${port}`);

await shutDown(await shutdown.promise);
