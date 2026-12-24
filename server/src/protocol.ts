/**
 * The messages between the relay and its clients (quiz and poll).
 *
 * Types only: the pages import them with `import type`, so nothing of the
 * server ends up in a page.
 */

/**
 * Machine-readable companion to the German `message` of an error. Clients
 * decide what is fatal by code, never by matching the display text.
 */
export type ErrorCode =
    | 'BAD_MESSAGE'
    | 'RATE_LIMITED'
    | 'SERVER_BUSY'
    | 'ROOM_NOT_FOUND'
    | 'ROOM_FULL'
    | 'ROOM_INACTIVE'
    | 'PLAYER_NOT_FOUND'
    | 'INVALID_SESSION'
    | 'ALREADY_JOINED'
    | 'JOIN_DENIED'
    | 'JOIN_QUEUE_FULL'
    | 'REQUEST_NOT_FOUND'
    | 'SEAT_TAKEN'
    | 'RESTORE_THROTTLED'
    | 'RESTORE_INVALID'
    | 'QUESTION_INVALID'
    | 'OPTION_INVALID'
    | 'OPTIONS_LIMIT'
    | 'NO_ACTIVE_QUESTION'
    // Distinct from the start_question codes above: a rejected late-joiner
    // append says nothing about whether the running vote is still valid.
    | 'APPEND_REJECTED'
    | 'NAME_INVALID'
    | 'RENAME_NOT_ALLOWED';

/**
 * Close code of a socket whose seat was taken over by a newer connection
 * (second tab / device). Clients must not reconnect on it.
 */
export type SessionReplacedCode = 4000;

/** Mirrors the folder names in audio/themes/. */
export type MusicThemeId = 'arcade' | 'cinematic' | 'modern_minimal' | 'classical' | 'lofi';
export type MusicChoice = MusicThemeId | 'none';
export type MusicTally = Record<MusicChoice, number>;

export type RoomPhase = 'lobby' | 'question' | 'closed' | 'result' | 'final';

/**
 * Layout of a matching round (quiz): the first `left` options are terms, the
 * rest assignments; `pairs` is how many pairs the answer needs. An answer is a
 * flat [term, assignment, …] index list.
 */
export interface MatchingLayout {
    readonly left: number;
    readonly pairs: number;
    /** A term can take several partners. */
    readonly reuseLeft: boolean;
    /** An assignment can take several partners. */
    readonly reuseRight: boolean;
}

/** One player's place in the quiz and how many places they moved up. */
export interface Place {
    readonly rank: number;
    readonly up: number;
}

/**
 * What the class got right together, in percent, and the goal it aims for
 * (null: the teacher plays without one).
 */
export interface TeamResult {
    readonly percent: number;
    readonly goal: number | null;
}

export interface LeaderboardEntry {
    readonly name: string;
    readonly score: number;
}

/** What the host learns about a player when it comes back. */
export interface HostPlayerState {
    readonly sessionId: string;
    readonly name: string;
    readonly avatar: string;
    readonly score: number;
    readonly isConnected: boolean;
    readonly hasAnswered: boolean;
    /** Never set for anonymous questions. */
    readonly currentAnswer: number[] | null;
}

/** Someone knocking at a locked room. */
export interface JoinRequest {
    readonly requestId: string;
    readonly name: string;
    readonly avatar: string;
}

/** A question as the players get it. */
export interface QuestionPayload {
    readonly type: 'question';
    readonly question: string;
    readonly code?: string;
    readonly codeLanguage?: string;
    readonly options: string[];
    readonly matching?: MatchingLayout;
    readonly index: number;
    readonly total: number;
    /** Seconds; 0 means no timer, the host ends the vote. */
    readonly duration: number;
    readonly categories?: string[];
    readonly doublePoints: boolean;
    /** Secret ballot: the host never receives who voted what. */
    readonly anonymous: boolean;
}

export interface QuestionMessage extends QuestionPayload {
    /** Computed by the server, so clients never compare clocks; null when untimed. */
    readonly remaining: number | null;
    readonly alreadySubmitted: boolean;
}

export interface ResultMessage {
    readonly type: 'result';
    readonly correct: number[];
    readonly isFinal: boolean;
    readonly questionIndex: number;
    /** Poll results: the options with their points. Null in the quiz. */
    readonly leaderboard: LeaderboardEntry[] | null;
    readonly playerScore: number;
    readonly place?: Place;
    readonly team?: TeamResult;
    /** Only on a replay: whether the podium is already out. */
    readonly revealed?: boolean;
    readonly isReplay?: true;
}

export interface JoinedMessage {
    readonly type: 'joined';
    readonly sessionId: string;
    readonly score: number;
    readonly playerName: string;
    readonly avatar: string;
    readonly isReconnect: boolean;
    readonly categories: string[];
    readonly musicTally: MusicTally;
    readonly musicLocked: boolean;
    readonly musicWinner: MusicChoice | null;
    readonly phase: RoomPhase;
}

export interface HostReconnectedMessage {
    readonly type: 'host_reconnected';
    readonly roomId: string;
    readonly players: HostPlayerState[];
    readonly phase: RoomPhase;
    readonly locked: boolean;
    readonly pendingJoins: JoinRequest[];
    // Missing when the room was restored after a restart of the relay.
    readonly categories?: string[];
    readonly musicTally?: MusicTally;
    readonly musicLocked?: boolean;
    readonly musicWinner?: MusicChoice | null;
    readonly lobbyMusic?: MusicChoice;
    readonly isRestored?: true;
}

export interface MusicVoteUpdate {
    readonly type: 'music_vote_update';
    readonly tally: MusicTally;
    readonly locked: boolean;
    readonly winner?: MusicChoice;
}

export interface ErrorMessage {
    readonly type: 'error';
    readonly code: ErrorCode;
    readonly message: string;
}

export interface PlayerJoinedMessage {
    readonly type: 'player_joined' | 'player_reconnected';
    readonly sessionId: string;
    readonly name: string;
    readonly avatar: string;
    readonly score: number;
    readonly playerCount: number;
}

export interface PlayerLeftMessage {
    readonly type: 'player_left';
    readonly sessionId: string;
    readonly name: string;
    readonly playerCount: number;
}

export interface OpenAnswerMessage {
    readonly type: 'player_answered';
    readonly sessionId: string;
    readonly anonymous?: false;
    readonly name: string;
    readonly answerData: number[];
    readonly answerTime: number;
    readonly elapsedMs: number | null;
}

/** Of a secret vote the host only learns that this player voted. */
export interface SecretAnswerMessage {
    readonly type: 'player_answered';
    readonly sessionId: string;
    readonly anonymous: true;
}

export type PlayerAnsweredMessage = OpenAnswerMessage | SecretAnswerMessage;

/** Everything the relay sends. */
export type ServerMessage =
    | { readonly type: 'heartbeat_ack' }
    | { readonly type: 'room_created'; readonly roomId: string; readonly sessionId: string }
    | {
          readonly type: 'room_not_found_try_restore';
          readonly roomId: string;
          readonly sessionId: string;
      }
    | HostReconnectedMessage
    | PlayerJoinedMessage
    | PlayerLeftMessage
    | PlayerAnsweredMessage
    | { readonly type: 'player_renamed'; readonly sessionId: string; readonly name: string }
    | { readonly type: 'player_avatar'; readonly sessionId: string; readonly avatar: string }
    | { readonly type: 'room_lock'; readonly locked: boolean }
    | ({ readonly type: 'join_request' } & JoinRequest)
    | { readonly type: 'join_request_resolved'; readonly requestId: string }
    | { readonly type: 'join_request_cancelled'; readonly requestId: string }
    | { readonly type: 'ballots'; readonly ballots: number[][] }
    | { readonly type: 'join_pending'; readonly requestId: string; readonly playerName: string }
    | JoinedMessage
    | { readonly type: 'name_changed'; readonly name: string }
    | QuestionMessage
    | { readonly type: 'option_appended'; readonly option: string }
    | ResultMessage
    | { readonly type: 'reveal_final' }
    | { readonly type: 'categories'; readonly categories: string[] }
    | MusicVoteUpdate
    | ErrorMessage
    | { readonly type: 'quiz_terminated' }
    | { readonly type: 'server_restarting' };

/** A question as the host sends it. */
export interface StartQuestionMessage {
    readonly type: 'start_question';
    readonly question: string;
    readonly code?: string;
    readonly codeLanguage?: string;
    readonly options: readonly string[];
    readonly matching?: MatchingLayout;
    readonly index: number;
    readonly total: number;
    readonly duration: number;
    readonly categories?: readonly string[];
    readonly doublePoints?: boolean;
    readonly anonymous?: boolean;
    /** The question that ran when the server restarted: answers stay counted. */
    readonly resume?: boolean;
}

export interface SendResultsMessage {
    readonly type: 'send_results';
    readonly correct: readonly number[];
    readonly isFinal?: boolean;
    readonly leaderboard?: readonly LeaderboardEntry[];
    readonly playerScores?: Readonly<Record<string, number>>;
    readonly playerPlaces?: Readonly<Record<string, Place>>;
    readonly team?: TeamResult | null;
}

/** What a host keeps of a player and gives back after a restart of the relay. */
export interface RestoredPlayer {
    readonly id: string;
    readonly name: string;
    readonly avatar?: string;
    readonly score: number;
    readonly place?: Place | null;
    readonly hasAnswered?: boolean;
}

export interface RestoreRoomMessage {
    readonly type: 'restore_room';
    readonly roomId: string;
    readonly sessionId: string;
    readonly players: readonly RestoredPlayer[];
    readonly phase?: RoomPhase;
    readonly questionIndex?: number;
    readonly locked?: boolean;
    // Only for a round that is over:
    readonly correct?: readonly number[];
    readonly leaderboard?: readonly LeaderboardEntry[] | null;
    readonly team?: TeamResult | null;
    readonly finalRevealed?: boolean;
}

/** Everything a client sends. The relay checks every field before it uses it. */
export type ClientMessage =
    | { readonly type: 'heartbeat' }
    | { readonly type: 'create_room' }
    | { readonly type: 'reconnect_host'; readonly roomId: string; readonly sessionId: string }
    | RestoreRoomMessage
    | {
          readonly type: 'join';
          readonly roomCode: string;
          readonly playerName?: string;
          readonly avatar?: string;
          readonly sessionId?: string;
      }
    | { readonly type: 'submit_answer'; readonly answerData: readonly number[] }
    | StartQuestionMessage
    | { readonly type: 'collect_ballots' }
    | SendResultsMessage
    | { readonly type: 'reveal_final' }
    | { readonly type: 'terminate' }
    | { readonly type: 'set_categories'; readonly categories: readonly string[] }
    | { readonly type: 'cast_music_vote'; readonly choice: MusicChoice }
    | { readonly type: 'lock_music_vote' }
    | { readonly type: 'update_avatar'; readonly avatar: string }
    | { readonly type: 'set_lobby_music'; readonly theme: MusicChoice }
    | { readonly type: 'append_option'; readonly option: string }
    | { readonly type: 'set_room_lock'; readonly locked: boolean }
    | {
          readonly type: 'resolve_join';
          readonly requestId: string;
          readonly decision: 'admit' | 'deny' | 'assign';
          /** With `assign`: the free seat the newcomer takes over. */
          readonly sessionId?: string;
      }
    | { readonly type: 'rename_player'; readonly sessionId: string; readonly name: string };
