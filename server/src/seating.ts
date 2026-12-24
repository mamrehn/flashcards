/** Puts players on their seats and tells everyone about it. */
import type { Connection } from './connection.ts';
import { MAX_PLAYERS_PER_ROOM } from './limits.ts';
import type { JoinedMessage, Place, TeamResult } from './protocol.ts';
import { newSessionId } from './room-registry.ts';
import type { Player, Room } from './room.ts';

/** A player's result fields besides the score. */
export function resultExtras(
    player: Player,
    team: TeamResult | null
): { place?: Place; team?: TeamResult } {
    return { ...(player.place ? { place: player.place } : {}), ...(team ? { team } : {}) };
}

/**
 * Replays the current phase to a (re)joining player so they see what everyone
 * else sees instead of landing in the lobby.
 */
function replayState(room: Room, player: Player): void {
    if (room.phase === 'question' && room.question) {
        player.connection?.send({
            ...room.question.payload,
            remaining: room.question.remainingSeconds(),
            alreadySubmitted: player.hasAnswered,
        });
    } else if (room.phase === 'final' && room.finalSnapshot) {
        const { correct, leaderboard, team, questionIndex } = room.finalSnapshot;
        player.connection?.send({
            type: 'result',
            correct,
            isFinal: true,
            questionIndex,
            leaderboard,
            playerScore: player.score,
            ...resultExtras(player, team),
            // Show the place on arrival only if the podium is already out.
            revealed: room.isFinalRevealed,
            isReplay: true,
        });
    }
}

function joinedMessage(
    room: Room,
    sessionId: string,
    player: Player,
    isReconnect: boolean
): JoinedMessage {
    return {
        type: 'joined',
        sessionId,
        score: player.score,
        playerName: player.name,
        avatar: player.avatar,
        isReconnect,
        categories: room.categories,
        musicTally: room.music.tally(),
        musicLocked: room.music.isLocked,
        musicWinner: room.music.winner,
        phase: room.phase,
    };
}

/** Welcomes the player on this seat and tells the host who sits there. */
function announce(room: Room, sessionId: string, player: Player, isReconnect: boolean): void {
    player.connection?.send(joinedMessage(room, sessionId, player, isReconnect));
    // Also for newcomers: a player who joined *after* the host started a
    // question still gets to see and answer it. Otherwise they sat in the
    // waiting view and their missing answer stalled "everyone has answered".
    replayState(room, player);
    room.sendToHost({
        type: isReconnect ? 'player_reconnected' : 'player_joined',
        sessionId,
        name: player.name,
        avatar: player.avatar,
        score: player.score,
        playerCount: room.connectedPlayerCount(),
    });
    console.log(
        `Player ${isReconnect ? 'reconnected to' : 'joined'} room ${room.id} ` +
            `(${room.connectedPlayerCount()} players)`
    );
}

/**
 * Binds a connection to an existing seat (reconnect, or a knock the host
 * assigned to a dropped-out player). The seat keeps its name, score and vote.
 * @param avatar - already sanitized; '' keeps the one of the seat
 */
export function takeSeat(
    room: Room,
    sessionId: string,
    player: Player,
    connection: Connection,
    avatar: string
): void {
    // Same session opened elsewhere (second tab / device): the older
    // connection loses the seat and is told not to reconnect.
    if (player.connection !== connection) player.connection?.replace();
    player.connection = connection;
    connection.seat = { kind: 'player', roomId: room.id, sessionId };
    if (avatar) player.avatar = avatar;
    announce(room, sessionId, player, true);
}

/** Opens a new seat; name and avatar are already sanitized. */
export function admitNewPlayer(
    room: Room,
    connection: Connection,
    name: string,
    avatar: string
): void {
    // The limit counts *connected* players. Seats are kept after a disconnect
    // so players can come back with their score; counting them would report
    // "full" in a room with lots of join/leave churn.
    if (room.connectedPlayerCount() >= MAX_PLAYERS_PER_ROOM) {
        connection.sendError('ROOM_FULL', `Raum ist voll (max. ${MAX_PLAYERS_PER_ROOM} Spieler).`);
        return;
    }
    const player: Player = {
        name,
        avatar,
        score: room.averageScore(),
        place: null,
        connection,
        hasAnswered: false,
        currentAnswer: null,
    };
    const sessionId = newSessionId();
    room.players.set(sessionId, player);
    connection.seat = { kind: 'player', roomId: room.id, sessionId };
    announce(room, sessionId, player, false);
}
