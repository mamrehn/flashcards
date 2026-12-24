# Connect / Reconnect State Diagrams

These diagrams cover **player** and **host** lifecycle states across page load,
network blips, and full page reloads, for both `quiz.html` and `poll.html`.

The two clients share the same WebSocket protocol
([server/src/protocol.ts](../server/src/protocol.ts)) and the same connection
([src/live/live-connection.ts](../src/live/live-connection.ts)), so the states
are nearly identical — quiz-specific notes are inline.

## Player lifecycle

```mermaid
stateDiagram-v2
    [*] --> PageLoad : page load / reload

    PageLoad --> AutoReconnecting : saved *player* session in localStorage
    PageLoad --> RoleSelection    : no saved session or saved *host* session

    RoleSelection --> JoinForm : click "Quiz/Umfrage beitreten"
    JoinForm --> Connecting    : submit (roomCode + name)

    Connecting --> Joined : server "joined" (isReconnect=false)
    Connecting --> RoleSelection : server "error" (room not found / full)

    AutoReconnecting --> ReconnectInFlight : send "join" with sessionId
    ReconnectInFlight --> Joined : server "joined" (isReconnect=true)
    ReconnectInFlight --> RoleSelection : server "error" → session store cleared

    state Joined {
        [*] --> InLobby
        InLobby --> InQuestion : "question" arrives
        InQuestion --> Submitted : player presses Submit (or timer auto-submit)
        Submitted --> InResult : "result" arrives
        InResult --> InQuestion : next "question" arrives
        InResult --> InFinal   : "result" with isFinal=true
        InQuestion --> InResult : "result" arrives (timer expired without submit)
        InFinal --> [*]
    }

    Joined --> SocketDown : WS close / heartbeat miss
    SocketDown --> BackoffWait : "Verbindung unterbrochen"
    BackoffWait --> ReconnectInFlight : reconnectBackoffMs delay elapsed
    BackoffWait --> SocketDown : connectWithRetry rejects (re-queue)

    Joined --> Terminated : server "quiz_terminated"
    Terminated --> RoleSelection : session store cleared

    note right of AutoReconnecting
        A page reload with a saved session
        needs no click: the client joins
        again by itself.
    end note

    note right of ReconnectInFlight
        join payload uses the stored
        sessionId and the stored name.
        The server ignores any new name
        sent on reconnect.
    end note
```

## Host lifecycle

Unlike the player, the host is _not_ auto-reconnected on page reload — they
need an explicit choice between resuming an existing game and starting a
fresh one. A saved host session surfaces the "Reconnect" button on
role-selection (pulsing CTA) instead of jumping straight in.

```mermaid
stateDiagram-v2
    [*] --> PageLoad
    PageLoad --> RoleSelection : always

    RoleSelection --> HostingNew : click "Quiz/Umfrage hosten"
    RoleSelection --> ReconnectInFlightHost : saved session + click "Reconnect"
    HostingNew --> RoomLive : server "host_assigned" (roomId issued)

    ReconnectInFlightHost --> RoomLive : server "host_reconnected"
    ReconnectInFlightHost --> RoomLive_New : server says room missing → recreate
    ReconnectInFlightHost --> RoleSelection : server "error" (other)

    state RoomLive {
        [*] --> Lobby
        Lobby --> ActiveQuestion : host clicks "Start"
        ActiveQuestion --> Results : Rounds ends the question
        Results --> ActiveQuestion : next question
        Results --> FinalResults : isFinal
        FinalResults --> [*]
    }

    RoomLive --> HostSocketDown : WS close
    HostSocketDown --> HostBackoff : "Verbindung unterbrochen"
    HostBackoff --> ReconnectInFlightHost
    HostBackoff --> HostSocketDown : retry exhausted (within budget)

    note right of HostSocketDown
        Server keeps the room alive for
        5 minutes after host disconnect.
        Players are NOT notified of the
        outage — they just sit in their
        current view until the host comes
        back or the grace timer expires.
    end note
```

## Mid-question disconnect — what the host does

This is the slice that motivated the rework. Before: a player reloading
mid-question caused the host to end the question immediately because the
remaining connected players had all answered. After: a grace timer holds the
auto-end so the reloader can rejoin.

```mermaid
stateDiagram-v2
    direction LR
    QuestionLive --> EvalAutoEnd : server forwards "player_left"

    state EvalAutoEnd <<choice>>
    EvalAutoEnd --> QuestionLive : not all connected have answered
    EvalAutoEnd --> GraceTimer   : all *other* connected have answered

    GraceTimer --> QuestionLive  : "player_reconnected" before timeout (cancel timer)
    GraceTimer --> QuestionEnds  : timer fires AND condition still holds
    GraceTimer --> QuestionLive  : timer fires but someone else also disconnected (re-eval)

    note right of GraceTimer
        DISCONNECT_GRACE_MS = 10 s, held by
        Rounds (quiz) and PollHost (poll).
        A player_reconnected cancels it.
        The regular per-question timer
        still ends the question if it
        runs out during the grace window.
    end note
```

## State-coverage checklist

Each row maps to a code path that must keep working. Cells name the class or
function that handles it: `QuizPlayer` and `PollPlayer` on the phones,
`QuizHost` with `Rounds` and `PollHost` on the board, and `seating.ts` with the
handlers in the relay. What a page shows first is decided by
`findStartingPoint` ([src/live/starting-point.ts](../src/live/starting-point.ts)).

| Scenario                            | Player handling                                                                             | Host handling                                                                               | Server handling                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| First-ever join                     | `openForm`, then `join`                                                                     | `player_joined`                                                                             | `admitNewPlayer`                                          |
| Reload in lobby                     | `findStartingPoint` → `resume`                                                              | `player_left`, then `player_reconnected`                                                    | `takeSeat` (phase=lobby)                                  |
| Reload mid-question                 | Same as above; the relay sends the `question` again with `remaining` and `alreadySubmitted` | `player_left` starts the grace timer (`Rounds.onPlayerLeft`) instead of ending the question | `takeSeat` → `replayState` (phase=question)               |
| Reload mid-result                   | Same as above; waits for the next question                                                  | `player_left`, `player_reconnected`                                                         | `takeSeat` (phase=result, nothing to replay — acceptable) |
| Reload after final                  | Same as above                                                                               | n/a (game over)                                                                             | `takeSeat` → `replayState` (phase=final)                  |
| Transient WS drop (no reload)       | `LiveConnection` connects again and sends `join` with the current `sessionId`               | Same as reload in lobby                                                                     | Same as the reload paths                                  |
| Relay restart (SIGTERM, SIGINT)     | `server_restarting`; `RoomReturn` asks for the room until the host is back                  | Connects again and sends `restore_room` with players and points                             | Tells everyone, closes the connections, exits             |
| Room expired while reconnecting     | `error` → session cleared, back to the first screen                                         | `restore_room`, or after a reload back to the first screen                                  | Replies with `error`                                      |
| Player tries to rename on reconnect | The form is not shown, the stored name is sent                                              | n/a                                                                                         | `takeSeat` keeps the name of the seat                     |

Anything not in this table is a state we are not handling on purpose (e.g. two
players reloading at the same instant — both just take the standard reconnect
path and the grace timer covers either ordering).
