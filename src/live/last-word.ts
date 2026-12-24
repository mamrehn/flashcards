import type { ClientMessage } from '../../server/src/protocol.ts';
import { connectWithRetry } from './connect.ts';
import { serverUrl } from './server-url.ts';

/**
 * Tells the relay one last thing on a line of its own, while there is no other.
 * @param greeting - who we are; the relay listens only after it has answered
 * @returns once the word has gone out
 */
export async function sayLastWord(greeting: ClientMessage, word: ClientMessage): Promise<void> {
    const socket = await connectWithRetry(serverUrl());
    await new Promise<void>((resolve) => {
        socket.addEventListener(
            'message',
            () => {
                socket.send(JSON.stringify(word));
                socket.close();
            },
            { once: true }
        );
        socket.addEventListener('close', () => resolve(), { once: true });
        socket.send(JSON.stringify(greeting));
    });
}
