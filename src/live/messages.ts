/**
 * Hands every message of the relay to the one who deals with it.
 *
 * @pure
 */
import type { ServerMessage } from '../../server/src/protocol.ts';

type MessageType = ServerMessage['type'];

type MessageOf<Type, Message = ServerMessage> = Message extends { readonly type: infer Own }
    ? Type extends Own
        ? Message
        : never
    : never;

/** One handler per message. What is missing here is of no interest to the page. */
export type MessageHandlers = {
    readonly [Type in MessageType]?: (message: MessageOf<Type>) => void;
};

export function handleMessage(message: ServerMessage, handlers: MessageHandlers): void {
    // The type of the message picks the handler for exactly this type.
    const handle = handlers[message.type] as ((message: ServerMessage) => void) | undefined;
    handle?.(message);
}
