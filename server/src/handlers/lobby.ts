/** The topics and the music shown before the first question. */
import { isMusicChoice } from '../music-vote.ts';
import type { RoomRegistry } from '../room-registry.ts';
import type { Room } from '../room.ts';
import { sanitizeCategories } from '../sanitize.ts';
import { forHost, forPlayer, type HandlerMap } from './handler.ts';

function sendMusicUpdate(room: Room): void {
    const update = room.music.update();
    room.sendToPlayers(update);
    room.sendToHost(update);
}

export function lobbyHandlers(
    rooms: RoomRegistry
): Pick<HandlerMap, 'set_categories' | 'cast_music_vote' | 'lock_music_vote' | 'set_lobby_music'> {
    return {
        /** The host pushes the topics after importing questions. */
        set_categories: forHost(rooms, (room, message) => {
            room.categories = sanitizeCategories(message['categories']);
            room.sendToPlayers({ type: 'categories', categories: room.categories });
        }),
        /** One vote per player; a later one replaces it. */
        cast_music_vote: forPlayer(rooms, (room, _player, sessionId, message) => {
            const { choice } = message;
            if (room.music.isLocked || !isMusicChoice(choice)) return;
            room.music.cast(sessionId, choice);
            sendMusicUpdate(room);
        }),
        /** At the start of the quiz. */
        lock_music_vote: forHost(rooms, (room) => {
            if (room.music.isLocked) return;
            room.music.lock();
            sendMusicUpdate(room);
        }),
        /** Players are not told about it. */
        set_lobby_music: forHost(rooms, (room, message) => {
            const { theme } = message;
            if (isMusicChoice(theme)) room.music.lobbyTheme = theme;
        }),
    };
}
