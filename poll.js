/**
 * Standalone live polling app.
 *
 * Lives next to quiz.js but never imports from it. Uses the same WebSocket
 * server protocol (create_room / join / start_question / submit_answer /
 * send_results / terminate) so the server stays untouched. Poll-specific
 * metadata that the server's whitelist would otherwise drop (picksPerVoter,
 * revealCount, source) is smuggled as the first element of `options` — a
 * sentinel string `__POLL_META__:{...}` that players strip before display.
 *
 * Two poll variants share one flow:
 *   - source: "players" — options are current room players' names (snapshotted
 *     at vote-start). For Klassensprecher elections, party feedback polls.
 *   - source: "fixed"   — options are host-typed strings. For surveys,
 *     excursion-location votes, etc.
 *
 * Both use ranked Borda aggregation. No points awarded. Top-`revealCount`
 * podium reveal (scales from 3-slot up to a full ranked list).
 */

/* ============================================================================
 * Connection plumbing shared with quiz.js (see ws-client.js).
 * ============================================================================ */
const {
    WS_URL,
    CLOSE_SESSION_REPLACED,
    FATAL_JOIN_CODES,
    connectWithRetry,
    reconnectBackoffMs,
    startHeartbeat,
    stopHeartbeat,
    markAlive,
    pingNow,
    createSessionStore,
} = globalThis.wsClient;

/* ============================================================================
 * Constants
 * ============================================================================ */
// First options[] slot carries this prefixed JSON; server's per-option 500-char
// validation gives us plenty of headroom for {picksPerVoter, revealCount, source}.
const POLL_META_PREFIX = '__POLL_META__:';
// Server caps options.length at MAX_OPTIONS_PER_QUESTION (250). Slot 0 is the
// metadata sentinel, leaving 249 real options — comfortably above
// MAX_PLAYERS_PER_ROOM (240) so a full-room Klassensprecher poll fits.
const MAX_REAL_OPTIONS = 240;
const MAX_PICKS_PER_VOTER = 20;
const MIN_DURATION_SEC = 5;
// Ranking a whole class takes time; the server accepts up to 600 s. Untimed
// polls (checkbox in the composer) send duration 0 and end by host click or
// once everyone has voted.
const MAX_DURATION_SEC = 600;
const PICKS_STORAGE_KEY = 'poll_last_picks';
// 24 h matches quiz.js. The server-side room expiry (2 h) is the real ceiling;
// this TTL is just for stale-entry cleanup if the user never returns. A poll
// that's been gone longer than this is no longer recoverable anyway.
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const activeSession = createSessionStore('poll_active_session', SESSION_TTL_MS);
const MAX_RECONNECT_ATTEMPTS = 30;
// After a server restart the room only exists again once the host restored
// it; a player with a known seat keeps retrying the join meanwhile.
const ROOM_WAIT_RETRY_MS = 3000;
const ROOM_WAIT_MAX_RETRIES = 20;

/* ============================================================================
 * Tiny helpers
 * ============================================================================ */

/**
 * Toast notification. Same visual pattern as quiz.js so the two apps feel
 * kindred; duplicated here per the no-touch-quiz directive.
 * @param {string} message
 * @param {'info'|'error'} [type]
 */
function showMessage(message, type = 'info') {
    const existing = document.querySelector('#toast-notification');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.className = `toast-notification toast-${type}`;
    // Announce to assistive tech: errors assertively, everything else politely.
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    document.body.append(toast);

    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            if (toast.parentNode) toast.remove();
        }, 300);
    }, 4000);
}

/**
 * Show a top-level view (role-selection / host-view / player-view) and hide
 * the others. View IDs match the markup in poll.html.
 * @param {string} id
 */
function showTopView(id) {
    for (const v of document.querySelectorAll('.view')) v.classList.remove('active');
    const el = document.querySelector(`#${CSS.escape(id)}`);
    if (el) el.classList.add('active');
    // The privacy link only belongs on the start screen — a tap mid-session
    // would navigate away from a running poll.
    document.querySelector('#privacy-footer')?.classList.toggle('hidden', id !== 'role-selection');
}

const HOST_STEPS = ['host-lobby', 'host-composer', 'host-voting', 'host-reveal'];
const PLAYER_STEPS = [
    'join-form',
    'player-waiting',
    'player-vote',
    'player-submitted',
    'player-reveal',
];

/**
 * Within host-view or player-view, show one step and hide its siblings. The
 * view carries the step as data-step (poll.css: the door moves with it).
 * @param {string[]} steps - HOST_STEPS or PLAYER_STEPS
 * @param {string} showId
 */
function showStep(steps, showId) {
    const shown = document.querySelector(`#${CSS.escape(showId)}`);
    const isNew = shown.classList.contains('hidden');
    for (const id of steps) {
        document.querySelector(`#${CSS.escape(id)}`).classList.toggle('hidden', id !== showId);
    }
    shown.closest('.view').dataset.step = showId;
    if (!isNew) return;
    globalThis.scrollTo(0, 0);
    if (shown.classList.contains('phone')) {
        shown.classList.add('phase-fly-up');
        shown.addEventListener('animationend', () => shown.classList.remove('phase-fly-up'), {
            once: true,
        });
    }
}

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function make(tag, className = '', text = '') {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
}

const NUMBER_WORDS = 'null einen zwei drei vier fünf sechs sieben acht neun zehn elf zwölf'.split(
    ' '
);

/**
 * @param {number} n
 * @returns {string} "zwei", from 13 on "13"
 */
function inWords(n) {
    return NUMBER_WORDS[n] ?? String(n);
}

/**
 * Session save/load/clear so a page reload mid-poll can re-attach without
 * re-entering a code.
 * @param role
 * @param roomId
 * @param sessionId
 * @param extra
 */
function saveActiveSession(role, roomId, sessionId, extra = {}) {
    activeSession.save({ role, roomId, sessionId, ...extra });
}

/**
 * The running question and what is chosen so far, kept in this tab only. A
 * phone that drops out or reloads finds its choice again, sent or not, and the
 * result still knows which question it answers.
 * @param {boolean} [isDone] - the result is out: asked again, it starts empty
 */
function saveBallot(isDone = false) {
    try {
        sessionStorage.setItem(
            PICKS_STORAGE_KEY,
            JSON.stringify({
                roomId: playerRoomCode,
                question: playerCurrentQuestion,
                meta: playerCurrentMeta,
                isSent: playerHasSubmitted,
                isDone,
                picks: playerSelectedRanks.map((rawIdx) => [rawIdx, optionLabel(rawIdx)]),
            })
        );
    } catch {
        /* private mode */
    }
}

/**
 * @returns {{question: string, meta: object|null, isSent: boolean, isDone: boolean, picks: Array<[number, string]>}|null}
 *   what this tab has kept from this room
 */
function loadBallot() {
    try {
        const kept = JSON.parse(sessionStorage.getItem(PICKS_STORAGE_KEY) || 'null');
        if (!kept || kept.roomId !== playerRoomCode || !Array.isArray(kept.picks)) return null;
        return kept;
    } catch {
        return null;
    }
}

/**
 * The kept choice, if it still belongs to the question on screen: the same
 * question can be asked again with other people in the room.
 * @returns {number[]} indices into the raw options
 */
function keptPicks() {
    const kept = loadBallot();
    if (!kept || kept.isDone || kept.question !== playerCurrentQuestion) return [];
    const stillThere = kept.picks.every(
        (pick) => Array.isArray(pick) && pick[1] !== '?' && optionLabel(pick[0]) === pick[1]
    );
    return stillThere ? kept.picks.map(([rawIdx]) => rawIdx) : [];
}
function clearLastPicks() {
    try {
        sessionStorage.removeItem(PICKS_STORAGE_KEY);
    } catch {
        /* private mode */
    }
}

/* ============================================================================
 * Metadata encoding
 *
 * options[0] = '__POLL_META__:' + JSON.stringify({picksPerVoter, revealCount,
 * source}); options[1..N] are the displayable choices. Players strip slot 0
 * before rendering; their submitted indices refer to slot positions in the
 * full options array (so a "first real option" submission is index 1, not 0).
 * The host computes Borda over those same indices.
 * ============================================================================ */

/**
 * @param {{picksPerVoter:number, revealCount:number|'all', source:'players'|'fixed'}} meta
 * @returns {string}
 */
function encodeMeta(meta) {
    return POLL_META_PREFIX + JSON.stringify(meta);
}

/**
 * @param {string} optionZero
 * @returns {{picksPerVoter:number, revealCount:number|'all', source:string}|null}
 */
function decodeMeta(optionZero) {
    if (typeof optionZero !== 'string' || !optionZero.startsWith(POLL_META_PREFIX)) {
        return null;
    }
    try {
        const obj = JSON.parse(optionZero.slice(POLL_META_PREFIX.length));
        if (!obj || typeof obj !== 'object') return null;
        const picks = Number(obj.picksPerVoter);
        const reveal = obj.revealCount === 'all' ? 'all' : Number(obj.revealCount);
        const source = obj.source === 'fixed' ? 'fixed' : 'players';
        if (!Number.isFinite(picks) || picks < 1) return null;
        if (reveal !== 'all' && (!Number.isFinite(reveal) || reveal < 1)) return null;
        return { picksPerVoter: picks, revealCount: reveal, source };
    } catch {
        return null;
    }
}

/* ============================================================================
 * Shared module state
 * ============================================================================ */

// Host state
let hostWs = null;
let hostRoomId = null;
let hostSessionId = null;
let hostWsReconnectAttempts = 0;
let hostSuppressReconnect = false;
// True while a reconnect attempt is in flight (awaiting connectWithRetry).
// Prevents the close handler, the `online` event, and a manual button click
// from racing into multiple parallel WebSocket connections.
let hostReconnecting = false;
let hostHeartbeat = null;
// players keyed by sessionId; value: { name, isConnected }
const hostPlayers = new Map();
// During an active poll: snapshot of the broadcast question payload + answers.
let hostActivePoll = null; // {question, options, picksPerVoter, revealCount, source, duration}
// Guard so endVote() can be triggered from multiple sources (timer, auto-end,
// host click) without re-sending results.
let hostPollEnding = false;
// Session ids that have voted in the active poll. Ballots are secret: the
// server keeps them unlinked and hands them over only on `collect_ballots`.
const hostVoters = new Set();
// endVote() asked for the ballots and is waiting for the server's `ballots`.
let hostAwaitingBallots = false;
// Rooms can be locked before a vote. Newcomers then knock and wait for the
// host; known sessions (reload, network drop, restarted laptop) rejoin as usual.
let hostRoomLocked = false;
// requestId -> {name} for knocks waiting on the host's decision.
const hostJoinRequests = new Map();
let hostTimerInterval = null;
// The grace-period endVote() scheduled when the countdown hits zero. Tracked so
// a vote that ended sooner (everyone voted, host click) can't have it fire
// into the *next* vote, closing that one seconds after it started.
let hostEndVoteTimeout = null;
// Pending results frame to send once a fresh hostWs is open after a transient
// drop. Without this, an endVote() that ran while the host WS was closed
// would compute the podium locally but never notify the players — they'd be
// stuck on the voting screen until reconnect or manual session end.
let hostPendingResults = null;
// Grace timer that defers maybeAutoEndVote when a disconnect makes the
// remaining connected players look all-voted. Lets a reloading voter rejoin
// before the vote closes around them.
let hostDisconnectGraceTimeout = null;
const DISCONNECT_GRACE_MS = 10_000;
// Outbound `append_option` labels waiting for a send slot, plus the timer that
// drains them. Callers arrive in bursts — the host_reconnected reconcile walks
// every player in one synchronous loop — and an unpaced burst that big trips
// the server's rate limiter, which drops late-joiners from the ballot and, past
// the abuse threshold, terminated the host's socket outright.
const hostAppendQueue = [];
let hostAppendTimer = null;
// The server refills its per-connection token bucket at 20 messages/s. Draining
// at 8 per 500 ms (16/s) stays under that indefinitely, so even a full class
// reconciling at once never drains the bucket. Kept honest by
// tests/server.ratelimit.test.js.
const HOST_APPEND_BATCH = 8;
const HOST_APPEND_INTERVAL_MS = 500;

// Player state
let playerWs = null;
let playerRoomCode = null;
let playerSessionId = null;
let playerName = null;
let playerWsReconnectAttempts = 0;
let playerSuppressReconnect = false;
// See hostReconnecting — same purpose.
let playerReconnecting = false;
let playerHeartbeat = null;
let playerCurrentMeta = null;
let playerCurrentAnonymous = false;
let playerDisplayOptions = []; // options[1..N] (sliced)
let playerOptionIndexBase = 1; // index of the first displayable option in raw options
let playerCurrentQuestion = ''; // raw question text
let playerSelectedRanks = []; // indices into raw options
let playerHasSubmitted = false;
let playerTimerInterval = null;
// True while the join form's first connect is in flight. A second tap (common
// while the server wakes up) used to open a second socket = a second player
// with the same name, i.e. a ghost voter and a duplicate candidate.
let playerJoining = false;
// Join retries while a restarted server waits for the host to restore the room.
let playerRoomWaitRetries = 0;

// Composer state for fixed source
const composerFixedOptions = ['', ''];

// Built-in question suggestions for the host — class-rep-style "Wer …" awards.
// All are source: "players" polls (voting for someone in the room). The host
// can always type their own question instead; suggestions are unobtrusive.
const POLL_SUGGESTIONS = [
    {
        title: 'Mebis-Sherpa',
        question:
            'Mebis-Sherpa: Wer hat die eigene Gruppe durch die tiefsten Mebis-Kapitel gecarried und alle mit Lösungen versorgt?',
    },
    {
        title: 'Koffein-Reaktor',
        question:
            'Koffein-Reaktor: Wer besteht nach drei Jahren eigentlich zu 80 % aus Energydrinks und Mate statt aus Wasser?',
    },
    {
        title: 'Linux-Prediger*in',
        question:
            'Linux-Prediger*in: Wer lässt keine Gelegenheit aus zu betonen, dass Windows Müll ist und Arch das einzig Wahre ist? (I use Arch, btw)',
    },
    {
        title: 'Git-Poet*in',
        question:
            'Git-Poet*in: Wer schreibt die wildesten Commit-Messages? (z. B. "update", "fix", "asdasd", "jetzt gehts")',
    },
    {
        title: 'Stealth-Gamer*in',
        question:
            'Stealth-Gamer*in: Wer hat im Unterricht völlig unbemerkt hunderte Stunden in Games versenkt?',
    },
    {
        title: 'Zukünftige*r Start-up-Milliardär*in',
        question:
            'Zukünftige*r Start-up-Milliardär*in: Wer gründet als Erstes ein Start-up für ein überkomplexes Gadget, das absolut niemand braucht?',
    },
    {
        title: 'Chief Hydration Officer (CHO)',
        question:
            'Chief Hydration Officer (CHO): Wer hat heldenhaft die Klasse am Wasserspender versorgt und vor dem Dehydrieren bewahrt?',
    },
    {
        title: 'ChatGPT-Magier*in',
        question:
            'ChatGPT-Magier*in: Wer hat die gesamte schulische Existenz aus perfekten Prompts zusammengeklebt – und es hat funktioniert?',
    },
    {
        title: 'Bullshit-Bingo-Legende',
        question:
            'Bullshit-Bingo-Legende: Schlecht gelernt, perfekt verkauft: Wer referiert souverän über Themen, die erst 5 Minuten vorher gegoogelt wurden?',
    },
    {
        title: 'Heimliche*r 1st-Level-Support',
        question:
            'Heimliche*r 1st-Level-Support: Wer ist die unfreiwillige Dauer-Hotline für die ByCS- und WLAN-Probleme der kompletten Klasse?',
    },
    {
        title: 'Berichtsheft-Pedant*in',
        question:
            'Berichtsheft-Pedant*in: Wer führt das Berichtsheft wie ein Git-Repo – mit fix:-Einträgen und einem Branch pro Quartal?',
    },
    {
        title: 'IHK-Stoiker*in',
        question:
            'IHK-Stoiker*in: Wer hat in der Abschlussprüfung eiskalt vier Sekunden vor Abgabe das letzte Kreuz gesetzt?',
    },
    {
        title: 'Hardware-Jünger*in',
        question:
            'Hardware-Jünger*in: Wer investiert das allererste richtige Gehalt sofort in eine RTX 5090?',
    },
    {
        title: 'Meme-Beauftragte*r',
        question:
            'Meme-Beauftragte*r: Wer postet im Klassenchat deutlich mehr Memes und :wq-Jokes als ernsthafte Nachrichten?',
    },
    {
        title: 'Open-Source-Philanthrop*in',
        question:
            'Open-Source-Philanthrop*in: Wer hat während des Unterrichts heimlich Bug-Bounties gesammelt oder Pull Requests eingereicht?',
    },
];

// Cycle state: the host walks a single shuffled order of all suggestions
// (randomized once per session, then deterministic). A substring filter from
// the question textarea is applied on top — cycling and auto-pick stay within
// matching suggestions. When the typed text matches nothing, the filter is
// ignored so a suggestion still shows (same as an empty input).
let suggestionOrder = [];
let suggestionCursor = 0;
let currentSuggestionIdx = null;

/* ============================================================================
 * DOM references — populated on DOMContentLoaded.
 * ============================================================================ */

let dom = {};

/**
 *
 */
function collectDom() {
    dom = {
        roleSelection: document.querySelector('#role-selection'),
        hostBtn: document.querySelector('#host-btn'),
        playerBtn: document.querySelector('#player-btn'),
        reconnectHostBtn: document.querySelector('#reconnect-host-btn'),
        reconnectPlayerBtn: document.querySelector('#reconnect-player-btn'),

        hostView: document.querySelector('#host-view'),
        hostLobby: document.querySelector('#host-lobby'),
        hostComposer: document.querySelector('#host-composer'),
        hostVoting: document.querySelector('#host-voting'),
        hostReveal: document.querySelector('#host-reveal'),

        playerView: document.querySelector('#player-view'),
        joinForm: document.querySelector('#join-form'),
        playerWaiting: document.querySelector('#player-waiting'),
        playerVote: document.querySelector('#player-vote'),
        playerSubmitted: document.querySelector('#player-submitted'),
        playerReveal: document.querySelector('#player-reveal'),

        // Lobby
        qrcodeEl: document.querySelector('#qrcode'),
        joinLink: document.querySelector('#join-link'),
        roomIdEl: document.querySelector('#room-id'),
        playerCountEl: document.querySelector('#player-count'),
        playerCountWords: document.querySelector('#player-count-words'),
        playersListEl: document.querySelector('#players-list'),
        duplicateNamesHint: document.querySelector('#duplicate-names-hint'),
        roomLockBtn: document.querySelector('#room-lock-btn'),
        knockPanel: document.querySelector('#knock-panel'),
        knockList: document.querySelector('#knock-list'),
        showComposerBtn: document.querySelector('#show-composer-btn'),

        // Composer
        composerQuestion: document.querySelector('#composer-question'),
        suggestionBox: document.querySelector('#suggestion-box'),
        suggestionText: document.querySelector('#suggestion-text'),
        applySuggestionBtn: document.querySelector('#apply-suggestion-btn'),
        cycleSuggestionBtn: document.querySelector('#cycle-suggestion-btn'),
        sourceRadios: document.querySelectorAll('input[name="poll-source"]'),
        fixedOptionsSection: document.querySelector('#fixed-options-section'),
        composerOptionsList: document.querySelector('#composer-options'),
        addOptionBtn: document.querySelector('#add-option-btn'),
        composerPicks: document.querySelector('#composer-picks'),
        composerPicksNote: document.querySelector('#composer-picks-note'),
        composerReveal: document.querySelector('#composer-reveal'),
        composerRevealAll: document.querySelector('#composer-reveal-all'),
        composerDuration: document.querySelector('#composer-duration'),
        composerUntimed: document.querySelector('#composer-untimed'),
        startVoteBtn: document.querySelector('#start-vote-btn'),
        backToLobbyBtn: document.querySelector('#back-to-lobby-btn'),

        // Voting (host)
        hostQuestionDisplay: document.querySelector('#host-question-display'),
        hostTimerBar: document.querySelector('#host-timer-bar'),
        hostTimerContainer: document.querySelector('#host-timer-container'),
        hostTimerSeconds: document.querySelector('#host-timer-seconds'),
        hostAnswersCount: document.querySelector('#host-answers-count'),
        hostTotalPlayers: document.querySelector('#host-total-players'),
        hostLiveOptions: document.querySelector('#host-live-options'),
        endVoteBtn: document.querySelector('#end-vote-btn'),

        // Reveal (host)
        hostRevealQuestion: document.querySelector('#host-reveal-question'),
        hostPodiumList: document.querySelector('#host-podium-list'),
        hostRevealTurnout: document.querySelector('#host-reveal-turnout'),
        hostRevealMeta: document.querySelector('#host-reveal-meta'),
        nextQuestionBtn: document.querySelector('#next-question-btn'),
        endSessionBtn: document.querySelector('#end-session-btn'),

        // Player
        roomCodeInput: document.querySelector('#room-code-input'),
        playerNameInput: document.querySelector('#player-name-input'),
        joinBtn: document.querySelector('#join-btn'),
        playerWaitingStatus: document.querySelector('#player-waiting-status'),
        playerNameDisplay: document.querySelector('#player-name-display'),
        playerQuestionText: document.querySelector('#player-question-text'),
        playerTimerBar: document.querySelector('#player-timer-bar'),
        playerTimerContainer: document.querySelector('#player-timer-container'),
        playerTimerSeconds: document.querySelector('#player-timer-seconds'),
        playerVoteHint: document.querySelector('#player-vote-hint'),
        rankOptions: document.querySelector('#rank-options'),
        voteSummary: document.querySelector('#vote-summary'),
        submitVoteBtn: document.querySelector('#submit-vote-btn'),
        submittedPicksEcho: document.querySelector('#submitted-picks-echo'),
        playerRevealQuestion: document.querySelector('#player-reveal-question'),
        playerPodiumList: document.querySelector('#player-podium-list'),
        playerPicksEcho: document.querySelector('#player-picks-echo'),

        // QR modal
        qrModalOverlay: document.querySelector('#qr-modal-overlay'),
        qrModalClose: document.querySelector('#qr-modal-close'),
        largeQrcode: document.querySelector('#large-qrcode'),
        joinLinkModal: document.querySelector('#join-link-modal'),
        modalRoomIdSpan: document.querySelector('#modal-room-id'),
    };
}

/* ============================================================================
 * QR code rendering
 * ============================================================================ */

/**
 * @param {string} roomId
 * @returns {string}
 */
function buildJoinUrl(roomId) {
    const loc = globalThis.location;
    const base = `${loc.protocol}//${loc.host}${loc.pathname}`;
    return `${base}?room=${encodeURIComponent(roomId)}`;
}

/**
 * @param {string} url
 */
function renderQrCode(url) {
    if (!dom.qrcodeEl) return;
    dom.qrcodeEl.innerHTML = '';
    if (typeof QRCode === 'undefined') return;
    try {
        new QRCode(dom.qrcodeEl, {
            text: url,
            // Drawn large and sized by CSS, so it stays sharp on a projector.
            width: 480,
            height: 480,
            correctLevel: QRCode.CorrectLevel.H,
        });
    } catch (error) {
        logger.error('QR generation failed:', error);
    }
}

/**
 * @param {string} url
 */
function renderLargeQrCode(url) {
    if (!dom.largeQrcode) return;
    dom.largeQrcode.innerHTML = '';
    if (typeof QRCode === 'undefined') return;
    try {
        new QRCode(dom.largeQrcode, {
            text: url,
            width: 600,
            height: 600,
            correctLevel: QRCode.CorrectLevel.H,
        });
    } catch (error) {
        logger.error('QR generation failed:', error);
    }
}

/* ============================================================================
 * Host: lifecycle
 * ============================================================================ */

/**
 * Open a fresh room. Called when user clicks "Umfrage hosten".
 */
async function initHost() {
    globalThis.useBoardTheme();
    showTopView('host-view');
    renderHostDoor();
    showStep(HOST_STEPS, 'host-lobby');

    hostWsReconnectAttempts = 0;
    hostSuppressReconnect = false;

    let ws;
    try {
        ws = await connectWithRetry(WS_URL);
    } catch {
        // The waiting room covers the page header: without this there is no way back.
        showTopView('role-selection');
        showMessage('Server nicht erreichbar. Bitte versuche es später erneut.', 'error');
        return;
    }

    attachHostWsHandlers(ws);
    ws.send(JSON.stringify({ type: 'create_room' }));
}

/**
 * Re-attach a previous host session after a page reload. Routes through the
 * unified reconnect logic so transient network failures keep retrying
 * instead of stranding the user. The active session is preserved on
 * failure so the reconnect button stays available for another try.
 * @param {{roomId:string, sessionId:string}} info
 */
function initHostReconnect(info) {
    hostRoomId = info.roomId;
    hostSessionId = info.sessionId;
    globalThis.useBoardTheme();
    showTopView('host-view');
    renderHostDoor();
    showStep(HOST_STEPS, 'host-lobby');
    hostWsReconnectAttempts = 0;
    hostSuppressReconnect = false;
    reconnectHostWs();
}

/**
 * Make `ws` the host socket and wire heartbeat, liveness and reconnect.
 * @param {WebSocket} ws
 */
function attachHostWsHandlers(ws) {
    hostWs = ws;
    ws.addEventListener('message', (ev) => {
        // Credit liveness to the socket that actually received the frame —
        // during a reconnect both sockets are briefly live — and ignore
        // anything still arriving on a socket we already replaced.
        markAlive(ws);
        if (ws !== hostWs) return;
        let msg;
        try {
            msg = JSON.parse(ev.data);
        } catch {
            return;
        }
        handleHostMessage(msg);
    });

    hostHeartbeat = stopHeartbeat(hostHeartbeat);
    hostHeartbeat = startHeartbeat(ws);

    ws.addEventListener('close', (ev) => {
        // Ignore stale close events from a previous WS instance we've
        // already replaced — otherwise an old socket's close (which can
        // fire seconds after we attached a new one) would tear down the
        // healthy current connection's keepalive and schedule a redundant
        // reconnect on top.
        if (ws !== hostWs) return;
        logger.log('Host WS closed');
        hostHeartbeat = stopHeartbeat(hostHeartbeat);
        if (ev.code === CLOSE_SESSION_REPLACED) {
            // Another tab/device now hosts this poll; reconnecting would
            // steal it back and forth forever.
            hostSuppressReconnect = true;
            showMessage('Diese Umfrage wird jetzt in einem anderen Fenster geleitet.', 'info');
            return;
        }
        if (!hostRoomId) {
            // Closed before there was a room: nothing to reconnect to.
            hardResetHost();
            showMessage('Verbindung unterbrochen. Bitte starte die Umfrage noch einmal.', 'error');
            return;
        }
        reconnectHostWs();
    });

    ws.addEventListener('error', (err) => {
        logger.error('Host WS error:', err);
    });
}

/**
 * Single source of truth for reconnect attempts. Called from the close
 * handler, the `online` event, and the manual reconnect button — guards
 * keep concurrent invocations from racing into multiple sockets, and a
 * failed connect schedules another attempt instead of giving up (which
 * previously stranded users when a transient network blip exhausted
 * connectWithRetry's inner budget on a single outer attempt).
 */
async function reconnectHostWs() {
    if (hostReconnecting) return;
    if (hostSuppressReconnect) return;
    if (!hostRoomId || !hostSessionId) return;
    if (hostWs && hostWs.readyState === WebSocket.OPEN) return;
    if (hostWsReconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        showMessage('Verbindung zum Server verloren. Bitte lade die Seite neu.', 'error');
        return;
    }
    hostReconnecting = true;
    hostWsReconnectAttempts++;
    showMessage(
        `Verbindung unterbrochen. Neuer Versuch ${hostWsReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}…`,
        'info'
    );
    let connectedWs;
    try {
        connectedWs = await connectWithRetry(WS_URL);
    } catch {
        hostReconnecting = false;
        if (hostSuppressReconnect) return;
        // Schedule another attempt instead of giving up — this is the
        // fix for "reconnect didn't work". A flaky mobile uplink can
        // exhaust connectWithRetry's inner ~30 s budget on a single outer
        // attempt, but we have plenty of outer budget left.
        const delay = reconnectBackoffMs(hostWsReconnectAttempts);
        setTimeout(reconnectHostWs, delay);
        return;
    }
    // Clear the in-flight guard before attaching handlers and sending. If
    // `ws.send` throws or a synchronous close event fires mid-setup, the
    // close handler's reconnectHostWs() call would otherwise early-return
    // on the still-true guard and we'd stall.
    hostReconnecting = false;
    if (hostSuppressReconnect || !hostRoomId) {
        // Ended by the host while the connection was being made.
        connectedWs.close();
        return;
    }
    attachHostWsHandlers(connectedWs);
    connectedWs.send(
        JSON.stringify({ type: 'reconnect_host', roomId: hostRoomId, sessionId: hostSessionId })
    );
    // Pending ballots/results and queued appends go out once the server has
    // confirmed us as host again (see 'host_reconnected').
    // Counter resets to 0 in the 'host_reconnected' message handler.
}

/**
 * Flush work that piled up while the host socket was down. Runs after the
 * server confirmed us as host (a restored room would reject it earlier).
 */
function flushHostBacklog() {
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) return;
    // An endVote() during the outage still needs the ballots.
    if (hostAwaitingBallots) hostWs.send(JSON.stringify({ type: 'collect_ballots' }));
    // Results computed while offline never reached players.
    if (hostPendingResults) {
        hostWs.send(JSON.stringify(hostPendingResults));
        hostPendingResults = null;
    }
    // Late-joiner options queued while the socket was down.
    flushAppendQueue();
}

/**
 * @param {object} msg
 */
function handleHostPlayerUpdate(msg) {
    switch (msg.type) {
        case 'player_joined': {
            hostPlayers.set(msg.sessionId, { name: msg.name, isConnected: true });
            // If a poll is in progress and it's voting on people in the room,
            // append the new joiner's name to the options so others can rank
            // them too. Appending (never inserting) keeps previously-submitted
            // indices valid.
            if (hostActivePoll && hostActivePoll.source === 'players' && !hostPollEnding) {
                appendPlayerToActivePoll(msg.name, msg.sessionId);
            }

            break;
        }
        case 'player_reconnected': {
            // Cancel any pending grace-period auto-end: a reconnect could mean
            // the player is back at the voting screen and about to submit.
            if (hostDisconnectGraceTimeout) {
                clearTimeout(hostDisconnectGraceTimeout);
                hostDisconnectGraceTimeout = null;
            }
            const existing = hostPlayers.get(msg.sessionId);
            if (existing) {
                existing.isConnected = true;
                existing.name = msg.name || existing.name;
            } else {
                hostPlayers.set(msg.sessionId, { name: msg.name, isConnected: true });
            }
            // The reconnecting player may not be in the poll's options yet —
            // they could have been disconnected at vote-start, or originally
            // joined during a host outage and thus never propagated to our
            // local poll state. appendPlayerToActivePoll's optionPlayerIds
            // check makes this idempotent if they're already represented.
            if (hostActivePoll && hostActivePoll.source === 'players' && !hostPollEnding) {
                appendPlayerToActivePoll(msg.name, msg.sessionId);
            }

            break;
        }
        case 'player_left': {
            const existing = hostPlayers.get(msg.sessionId);
            if (existing) existing.isConnected = false;

            break;
        }
        // No default
    }
    refreshPlayersUI();
    // Voting view: the count denominator changes too; refresh and check if
    // the disconnect left the remaining connected players all-voted. For
    // `player_left` we defer the auto-end through a grace timer so a
    // reloading voter can rejoin before the vote closes around them.
    if (hostActivePoll) {
        refreshHostVotingProgress();
        if (msg.type === 'player_left') {
            scheduleDisconnectGraceEnd();
        } else {
            maybeAutoEndVote();
        }
    }
}

/**
 * Defer maybeAutoEndVote by DISCONNECT_GRACE_MS so a page-reloading voter
 * isn't kicked out of the vote between their `player_left` and
 * `player_reconnected` events. Idempotent: re-entry while a timer is
 * already pending is a no-op.
 */
function scheduleDisconnectGraceEnd() {
    if (hostDisconnectGraceTimeout) return;
    hostDisconnectGraceTimeout = setTimeout(() => {
        hostDisconnectGraceTimeout = null;
        maybeAutoEndVote();
    }, DISCONNECT_GRACE_MS);
}

/**
 * @param {string} name
 * @param {Set<string>} taken - labels already on the ballot
 * @returns {string} the name, with " (2)", " (3)" … when it is taken
 */
function freeLabel(name, taken) {
    const baseName = (name || 'Gast').trim() || 'Gast';
    let label = baseName;
    let n = 2;
    while (taken.has(label)) label = `${baseName} (${n++})`;
    return label;
}

/**
 * Append a name to the active `source: 'players'` poll's option list, both
 * locally (so the host's voting view shows it) and via `append_option` to the
 * server (which broadcasts to all connected players so they can rank the new
 * person too). De-duplicates against existing options with a "(2)", "(3)" …
 * suffix the same way the initial snapshot does.
 *
 * Idempotent by sessionId: if the session already has an entry in
 * `hostActivePoll.optionPlayerIds`, this is a no-op. That lets us call it
 * safely from `player_joined`, `player_reconnected` (which can fire
 * repeatedly across a flaky session), and the `host_reconnected` reconcile
 * path — they're all "make sure this player has an option" callers.
 * @param {string} rawName
 * @param {string|null} sessionId — null only for non-player sources, where
 *   this function shouldn't be called anyway.
 */
function appendPlayerToActivePoll(rawName, sessionId) {
    if (!hostActivePoll) return;
    if (
        sessionId &&
        hostActivePoll.optionPlayerIds &&
        hostActivePoll.optionPlayerIds.has(sessionId)
    ) {
        return;
    }

    const label = freeLabel(rawName, new Set(hostActivePoll.realOptions));

    // Mirror the server-side ceiling (MAX_OPTIONS_PER_QUESTION = 250 incl.
    // the meta sentinel at slot 0). Beyond this the server would reject the
    // append_option and the host UI would diverge from reality.
    if (hostActivePoll.options.length >= MAX_REAL_OPTIONS + 1) {
        showMessage(
            `Maximale Anzahl Optionen erreicht — ${label} wird in diesem Durchgang nicht zur Wahl gestellt.`,
            'info'
        );
        return;
    }

    hostActivePoll.realOptions.push(label);
    hostActivePoll.options.push(label);
    if (sessionId && hostActivePoll.optionPlayerIds) {
        hostActivePoll.optionPlayerIds.add(sessionId);
    }
    // Queue rather than send: callers arrive in bursts (the host_reconnected
    // reconcile walks every player in one synchronous loop), and a burst that
    // big trips the server's rate limiter — dropping options at best and
    // terminating the host's socket at worst.
    hostAppendQueue.push(label);
    flushAppendQueue();
    renderHostVotingView();
}

/**
 * Drain `hostAppendQueue` at a rate the server's rate limiter tolerates. Sends
 * the first batch immediately so a lone late-joiner still appears instantly;
 * only a genuine burst gets spread out. Labels stay queued while the host
 * socket is down and go out once it is back.
 */
function flushAppendQueue() {
    if (hostAppendTimer !== null) return;
    if (hostAppendQueue.length === 0) return;
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) return;

    for (let i = 0; i < HOST_APPEND_BATCH && hostAppendQueue.length > 0; i++) {
        const option = hostAppendQueue.shift();
        try {
            hostWs.send(JSON.stringify({ type: 'append_option', option }));
        } catch {
            // Socket died mid-drain — put it back and let the reconnect retry.
            hostAppendQueue.unshift(option);
            break;
        }
    }

    if (hostAppendQueue.length > 0) {
        hostAppendTimer = setTimeout(() => {
            hostAppendTimer = null;
            flushAppendQueue();
        }, HOST_APPEND_INTERVAL_MS);
    }
}

/**
 * Drop any queued appends. Called when a vote ends or a new one starts —
 * labels from the previous round would land on the wrong option list.
 */
function clearAppendQueue() {
    hostAppendQueue.length = 0;
    if (hostAppendTimer !== null) {
        clearTimeout(hostAppendTimer);
        hostAppendTimer = null;
    }
}

/**
 * A player voted. Ballots are secret, so this only records *that* they voted
 * (for the "X von Y" counter and the auto-end check).
 * @param {object} msg
 */
function handleHostAnswer(msg) {
    if (!hostActivePoll || hostPollEnding) return;
    if (typeof msg.sessionId !== 'string') return;
    hostVoters.add(msg.sessionId);
    refreshHostVotingProgress();
    // If a recent disconnect set a grace timer, let it decide when to end —
    // closing the vote the moment the remaining voters finish would lock a
    // reloading voter out of the poll.
    if (hostDisconnectGraceTimeout) return;
    maybeAutoEndVote();
}

/**
 * Auto-end the vote when every currently-connected player has submitted —
 * there's nothing more to wait for. Idempotent: the hostPollEnding guard
 * prevents double-firing across this, the timer setTimeout, and a manual
 * "Umfrage jetzt beenden" click.
 */
function maybeAutoEndVote() {
    if (!hostActivePoll || hostPollEnding) return;
    const connectedIds = [];
    for (const [sid, p] of hostPlayers.entries()) {
        if (p.isConnected) connectedIds.push(sid);
    }
    if (connectedIds.length === 0) return;
    const allVoted = connectedIds.every((sid) => hostVoters.has(sid));
    if (!allVoted) return;
    endVote();
}

const HOST_PLAYER_UPDATE_TYPES = new Set(['player_joined', 'player_reconnected', 'player_left']);

// Server-side `start_question` validation failures. Deliberately excludes the
// `append_option` rejections (APPEND_REJECTED) and the rate-limit warning —
// those say nothing about whether the running vote is still valid.
const QUESTION_REJECTION_CODES = new Set(['QUESTION_INVALID', 'OPTIONS_LIMIT', 'OPTION_INVALID']);

/**
 * Drop the running vote without results (server rejected it, or a server
 * restart lost its ballots) and return to the composer.
 * @param {string} [message]
 */
function abortActiveVote(message) {
    if (hostTimerInterval) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
    }
    clearEndVoteTimeout();
    clearAppendQueue();
    hostActivePoll = null;
    hostPollEnding = false;
    hostAwaitingBallots = false;
    hostVoters.clear();
    if (message) showMessage(message, 'error');
    showStep(HOST_STEPS, 'host-composer');
}

/**
 * Reconcile local state with the server's after a (re)connect: players,
 * who already voted, lock state, and pending knocks.
 * @param {object} msg - the host_reconnected payload
 */
function reconcileHostState(msg) {
    // Any joins, leaves, or submissions that happened during the brief WS gap
    // were never delivered to the host (the server's send-to-host call
    // short-circuits on a closed socket), so the local maps may have stale
    // isConnected flags or missing votes. Without this, the
    // auto-end-when-all-voted check could stall.
    if (Array.isArray(msg.players)) {
        const serverIds = new Set();
        for (const p of msg.players) {
            if (!p || typeof p.sessionId !== 'string') continue;
            serverIds.add(p.sessionId);
            const existing = hostPlayers.get(p.sessionId);
            hostPlayers.set(p.sessionId, {
                name: p.name || (existing && existing.name) || 'Gast',
                isConnected: !!p.isConnected,
            });
            if (hostActivePoll && !hostPollEnding && p.hasAnswered) hostVoters.add(p.sessionId);
            // A player who joined during the host's outage was never appended
            // to the active poll's options. appendPlayerToActivePoll's
            // optionPlayerIds check makes this idempotent for known sessions.
            if (
                p.isConnected &&
                hostActivePoll &&
                hostActivePoll.source === 'players' &&
                !hostPollEnding
            ) {
                appendPlayerToActivePoll(p.name, p.sessionId);
            }
        }
        // Drop any local entries the server no longer knows about. Collect
        // first, then delete, so we don't mutate the Map during iteration.
        const ghostIds = [];
        for (const sid of hostPlayers.keys()) {
            if (!serverIds.has(sid)) ghostIds.push(sid);
        }
        for (const sid of ghostIds) hostPlayers.delete(sid);
    }
    if (typeof msg.locked === 'boolean') hostRoomLocked = msg.locked;
    hostJoinRequests.clear();
    if (Array.isArray(msg.pendingJoins)) {
        for (const req of msg.pendingJoins) {
            if (req && typeof req.requestId === 'string') {
                hostJoinRequests.set(req.requestId, { name: req.name || 'Gast' });
            }
        }
    }
}

/**
 * Host-side message dispatcher.
 * @param {object} msg
 */
function handleHostMessage(msg) {
    if (HOST_PLAYER_UPDATE_TYPES.has(msg.type)) {
        handleHostPlayerUpdate(msg);
        return;
    }
    switch (msg.type) {
        case 'room_created': {
            hostRoomId = msg.roomId;
            hostSessionId = msg.sessionId;
            hostWsReconnectAttempts = 0;
            hostRoomLocked = false;
            hostJoinRequests.clear();
            saveActiveSession('host', hostRoomId, hostSessionId);
            renderHostLobby();
            renderHostDoor();
            break;
        }
        case 'host_reconnected': {
            // Reset the budget — a flaky connection that reconnects many
            // times across a long session would otherwise run dry.
            hostWsReconnectAttempts = 0;
            // A restored room (server restart) lost the running vote's
            // ballots — secret ballots only ever lived on the server.
            if (msg.isRestored && (hostAwaitingBallots || (hostActivePoll && !hostPollEnding))) {
                abortActiveVote(
                    'Die Abstimmung wurde durch einen Serverneustart unterbrochen. Bitte starte sie erneut.'
                );
            }
            reconcileHostState(msg);
            renderHostLobby();
            renderHostDoor();
            flushHostBacklog();
            if (hostActivePoll) {
                refreshHostVotingProgress();
                maybeAutoEndVote();
            }
            break;
        }
        case 'room_not_found_try_restore': {
            // The server lost the room (restart / deploy). Re-create it with
            // the same code so players' saved sessions rejoin on their own.
            if (!hostWs || hostWs.readyState !== WebSocket.OPEN) break;
            hostWs.send(
                JSON.stringify({
                    type: 'restore_room',
                    roomId: hostRoomId,
                    sessionId: hostSessionId,
                    players: [...hostPlayers.entries()].map(([id, p]) => ({ id, name: p.name })),
                    locked: hostRoomLocked,
                })
            );
            break;
        }
        case 'player_answered': {
            handleHostAnswer(msg);
            break;
        }
        case 'ballots': {
            onBallotsReceived(msg.ballots);
            break;
        }
        case 'player_renamed': {
            const p = hostPlayers.get(msg.sessionId);
            if (p && typeof msg.name === 'string') {
                p.name = msg.name;
                refreshPlayersUI();
            }
            break;
        }
        case 'room_lock': {
            hostRoomLocked = msg.locked === true;
            renderHostDoor();
            break;
        }
        case 'join_request': {
            if (typeof msg.requestId === 'string') {
                hostJoinRequests.set(msg.requestId, { name: msg.name || 'Gast' });
                renderHostDoor();
            }
            break;
        }
        case 'join_request_cancelled':
        case 'join_request_resolved': {
            hostJoinRequests.delete(msg.requestId);
            renderHostDoor();
            break;
        }
        case 'server_restarting': {
            showMessage('Server startet neu – Verbindung wird wiederhergestellt …', 'info');
            break;
        }
        case 'quiz_terminated': {
            showMessage(
                'Die Umfrage ist beendet: Ein Raum bleibt höchstens zwei Stunden offen.',
                'info'
            );
            hardResetHost();
            break;
        }
        case 'error': {
            if (msg.code === 'RATE_LIMITED') break;
            showMessage(msg.message || 'Unbekannter Fehler', 'error');
            if (!hostRoomId) {
                // No room was opened: back to the start, not a lobby without a code.
                hardResetHost();
                break;
            }
            // If the server rejected the start_question we just sent, the
            // host UI has already transitioned into "host-voting" with a
            // running timer — but no players will ever see the question.
            // Roll back to the composer so the host can fix the input. Only
            // for *that* class of error: rolling back on any error at all
            // meant an unrelated frame destroyed a vote running fine for
            // everyone else.
            if (hostActivePoll && !hostPollEnding && QUESTION_REJECTION_CODES.has(msg.code)) {
                abortActiveVote();
            }
            break;
        }
        // player_avatar / music / categories — irrelevant for poll, ignored.
        default: {
            break;
        }
    }
}

/**
 *
 */
function renderHostLobby() {
    // Guard against a stray render before `room_created` lands — a spurious
    // host_reconnected (or any caller that races ahead of room creation)
    // would otherwise throw on the slice.
    if (!hostRoomId) return;
    const displayCode = hostRoomId.slice(0, 2) + ' ' + hostRoomId.slice(2, 4);
    dom.roomIdEl.textContent = displayCode;
    if (dom.modalRoomIdSpan) dom.modalRoomIdSpan.textContent = displayCode;
    const url = buildJoinUrl(hostRoomId);
    const shortUrl = 'bycs.link/wer-hat';
    dom.joinLink.textContent = shortUrl;
    dom.joinLink.href = url;
    if (dom.joinLinkModal) {
        dom.joinLinkModal.textContent = shortUrl;
        dom.joinLinkModal.href = url;
    }
    renderQrCode(url);
    renderLargeQrCode(url);
    refreshPlayersUI();
}

/**
 * Case-/space-insensitive key for spotting the same name twice.
 * @param {string} name
 * @returns {string}
 */
function nameKey(name) {
    return String(name || '')
        .toLocaleLowerCase('de')
        .replaceAll(/\s+/g, ' ')
        .trim();
}

/**
 * @param {string} sessionId
 * @returns {HTMLButtonElement}
 */
function playerChip(sessionId) {
    const chip = make('button', 'player-item player-chip');
    chip.type = 'button';
    chip.dataset.id = sessionId;
    chip.append(make('span', 'player-name'));
    chip.addEventListener('click', () => renamePlayer(sessionId));
    return chip;
}

/**
 * Player chips. A name that appears more than once is flagged — in an
 * election that is usually one person on two devices (or a rejoin without
 * the saved session). Tapping a chip lets the host rename that player.
 */
function refreshPlayersUI() {
    const connected = [...hostPlayers.values()].filter((p) => p.isConnected);
    dom.playerCountEl.textContent = String(connected.length);
    dom.playerCountWords.textContent = connected.length === 1 ? 'ist dabei' : 'sind dabei';

    const nameCounts = new Map();
    for (const p of hostPlayers.values()) {
        const key = nameKey(p.name);
        nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    }

    let crowd = 'class';
    if (hostPlayers.size > 30) crowd = hostPlayers.size > 35 ? 'crowd' : 'many';
    dom.playersListEl.dataset.crowd = crowd;

    // Only new names slide in: keep the ones already on the board.
    const known = new Map([...dom.playersListEl.children].map((el) => [el.dataset.id, el]));
    dom.playersListEl.replaceChildren(
        ...[...hostPlayers].map(([sid, p]) => {
            const chip = known.get(sid) ?? playerChip(sid);
            const isDuplicate = nameCounts.get(nameKey(p.name)) > 1;
            chip.classList.toggle('disconnected', !p.isConnected);
            chip.classList.toggle('duplicate', isDuplicate);
            chip.classList.toggle('long-name', p.name.length > 9);
            chip.firstChild.textContent = p.name;
            if (p.isConnected) chip.removeAttribute('aria-label');
            else chip.setAttribute('aria-label', `${p.name} (getrennt)`);
            chip.title = isDuplicate
                ? 'Dieser Name ist mehrfach im Raum. Tippen zum Ändern.'
                : 'Tippen, um den Namen zu ändern';
            return chip;
        })
    );
    dom.duplicateNamesHint.classList.toggle(
        'hidden',
        [...nameCounts.values()].every((n) => n === 1)
    );
    // The knock panel offers dropped-out seats, which just changed.
    renderHostDoor();
}

/**
 * Host edits a player's name (censoring). The player sees the new name and
 * cannot change it back. Not possible while a vote is running, because the
 * names are the ballot options then.
 * @param {string} sessionId
 */
async function renamePlayer(sessionId) {
    const p = hostPlayers.get(sessionId);
    if (!p) return;
    if (hostActivePoll && !hostPollEnding) {
        showMessage('Während einer Abstimmung können Namen nicht geändert werden.', 'info');
        return;
    }
    const input = await uiPrompt(`Neuer Name für „${p.name}“:`, p.name, {
        confirmText: 'Umbenennen',
        maxLength: 50,
    });
    if (input === null) return;
    const name = sanitizePlayerName(input);
    if (!name) {
        showMessage('Der Name muss Buchstaben oder Ziffern enthalten (keine Emojis).', 'error');
        return;
    }
    if (name === p.name) return;
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        showMessage('Keine Verbindung zum Server.', 'error');
        return;
    }
    hostWs.send(JSON.stringify({ type: 'rename_player', sessionId, name }));
}

/* ============================================================================
 * Host: room lock ("door") and knock requests
 *
 * A locked room still lets every known session back in (page reload, network
 * drop, restarted laptop — the session lives in localStorage). Only devices
 * without a session knock; the host admits them as new, puts them back on a
 * dropped-out player's seat (keeping that seat's name and vote, so nobody
 * gets a second ballot), or turns them away.
 * ============================================================================ */

function toggleRoomLock() {
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        showMessage('Keine Verbindung zum Server.', 'error');
        return;
    }
    hostWs.send(JSON.stringify({ type: 'set_room_lock', locked: !hostRoomLocked }));
}

/**
 * @param {string} requestId
 * @param {'admit'|'deny'|'assign'} decision
 * @param {string} [sessionId] - seat to assign
 */
function resolveJoinRequest(requestId, decision, sessionId) {
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        showMessage('Keine Verbindung zum Server.', 'error');
        return;
    }
    hostWs.send(JSON.stringify({ type: 'resolve_join', requestId, decision, sessionId }));
}

/** Lock button state + the list of devices knocking at the door. */
function renderHostDoor() {
    if (dom.roomLockBtn) {
        dom.roomLockBtn.replaceChildren(
            globalThis.symbols.icon(hostRoomLocked ? 'lock' : 'unlock', 24),
            make('span', 'room-lock-text', hostRoomLocked ? 'Raum gesperrt' : 'Raum offen')
        );
        dom.roomLockBtn.setAttribute('aria-pressed', String(hostRoomLocked));
        dom.roomLockBtn.classList.toggle('locked', hostRoomLocked);
        dom.roomLockBtn.title = hostRoomLocked
            ? 'Raum gesperrt: Neue Geräte müssen anklopfen. Tippen zum Öffnen (lässt Wartende herein).'
            : 'Raum offen. Tippen zum Sperren: Neue Geräte müssen dann anklopfen.';
    }
    const panel = dom.knockPanel;
    const list = dom.knockList;
    if (!panel || !list) return;
    panel.classList.toggle('hidden', hostJoinRequests.size === 0);
    list.innerHTML = '';
    const freeSeats = [...hostPlayers.entries()].filter(([, p]) => !p.isConnected);
    for (const [requestId, req] of hostJoinRequests) {
        const li = document.createElement('li');
        li.className = 'knock-item';
        const name = document.createElement('span');
        name.className = 'knock-name';
        name.textContent = req.name;
        li.append(name);

        const actions = document.createElement('div');
        actions.className = 'knock-actions';
        if (freeSeats.length > 0) {
            const select = document.createElement('select');
            select.className = 'knock-seat';
            select.setAttribute('aria-label', `Platz für ${req.name} wählen`);
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = 'Zurück auf den Platz von …';
            select.append(placeholder);
            // Suggest the seat with the same name first.
            const sorted = freeSeats.toSorted(
                ([, a], [, b]) =>
                    Number(nameKey(b.name) === nameKey(req.name)) -
                    Number(nameKey(a.name) === nameKey(req.name))
            );
            for (const [sid, p] of sorted) {
                const opt = document.createElement('option');
                opt.value = sid;
                opt.textContent = p.name;
                select.append(opt);
            }
            select.addEventListener('change', () => {
                if (select.value) resolveJoinRequest(requestId, 'assign', select.value);
            });
            actions.append(select);
        }
        const admit = document.createElement('button');
        admit.type = 'button';
        admit.className = 'push-quiet knock-admit';
        admit.textContent = 'Neu hereinlassen';
        admit.addEventListener('click', () => resolveJoinRequest(requestId, 'admit'));
        const deny = document.createElement('button');
        deny.type = 'button';
        deny.className = 'push-quiet knock-deny';
        deny.textContent = 'Ablehnen';
        deny.addEventListener('click', () => resolveJoinRequest(requestId, 'deny'));
        actions.append(admit, deny);
        li.append(actions);
        list.append(li);
    }
}

/* ============================================================================
 * Host: composer (live-typed questions)
 * ============================================================================ */

/**
 * Switch from the lobby into the question composer.
 */
function openComposer() {
    showStep(HOST_STEPS, 'host-composer');
    // Default to player-source on a fresh composer (typical use case is voting
    // on people in the room); preserve choice on subsequent openings.
    renderComposerOptionsList();
    updateFixedSectionVisibility();
    refreshSuggestionForInput();
    updatePicksNote();
    dom.composerQuestion.focus();
}

/** With several favourites their order counts: say it where the number is set. */
function updatePicksNote() {
    const picks = Number.parseInt(dom.composerPicks.value, 10) || 1;
    dom.composerPicksNote.textContent = picks > 1 ? 'Der erste zählt am meisten.' : '';
}

/**
 * Lazily shuffle the suggestion order once per session (Fisher-Yates) and
 * seed the cursor at position 0.
 */
function ensureSuggestionOrder() {
    if (suggestionOrder.length === POLL_SUGGESTIONS.length) return;
    suggestionOrder = POLL_SUGGESTIONS.map((_, i) => i);
    for (let i = suggestionOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [suggestionOrder[i], suggestionOrder[j]] = [suggestionOrder[j], suggestionOrder[i]];
    }
    suggestionCursor = 0;
    currentSuggestionIdx = suggestionOrder[0];
}

/**
 * Case-insensitive substring match against title OR question.
 * @param {number|null} idx
 * @param {string} q lowercased filter (empty string = match any)
 * @returns {boolean}
 */
function suggestionMatches(idx, q) {
    if (!q) return true;
    if (idx === null) return false;
    const s = POLL_SUGGESTIONS[idx];
    return s.title.toLowerCase().includes(q) || s.question.toLowerCase().includes(q);
}

/**
 * Returns the filter to apply: the lowercased trimmed input, or '' if no
 * suggestion would match it (in which case the cycle behaves as if the input
 * were empty — any suggestion is fair game).
 * @returns {string}
 */
function effectiveSuggestionFilter() {
    const raw = dom.composerQuestion ? dom.composerQuestion.value : '';
    const q = raw.trim().toLowerCase();
    if (!q) return '';
    const anyMatch = POLL_SUGGESTIONS.some((_, i) => suggestionMatches(i, q));
    return anyMatch ? q : '';
}

/**
 * Walk the shuffled order forward until landing on a suggestion that matches
 * the active filter. When `forceAdvance` is true, the currently-shown
 * suggestion is skipped so the "Anderer Vorschlag" button actually moves.
 * @param {boolean} forceAdvance
 */
function advanceSuggestion(forceAdvance) {
    ensureSuggestionOrder();
    const q = effectiveSuggestionFilter();
    const n = suggestionOrder.length;
    const start = forceAdvance ? suggestionCursor + 1 : suggestionCursor;
    for (let step = 0; step < n; step++) {
        const pos = (start + step) % n;
        const idx = suggestionOrder[pos];
        if (forceAdvance && idx === currentSuggestionIdx) continue;
        if (suggestionMatches(idx, q)) {
            suggestionCursor = pos;
            currentSuggestionIdx = idx;
            return;
        }
    }
}

/**
 * Called on every textarea content change. Keeps the displayed suggestion
 * if it still matches the new filter, otherwise jumps to the next one that
 * does.
 */
function refreshSuggestionForInput() {
    ensureSuggestionOrder();
    const q = effectiveSuggestionFilter();
    if (!suggestionMatches(currentSuggestionIdx, q)) {
        advanceSuggestion(false);
    }
    renderSuggestionBox();
}

/**
 * Render the suggestion box. Hidden only before the shuffled order has been
 * seeded (i.e. before the composer has opened); once seeded the cycle always
 * has a current entry to show.
 */
function renderSuggestionBox() {
    if (!dom.suggestionBox) return;
    if (currentSuggestionIdx === null) {
        dom.suggestionBox.classList.add('hidden');
        return;
    }
    const s = POLL_SUGGESTIONS[currentSuggestionIdx];
    dom.suggestionBox.classList.remove('hidden');
    dom.suggestionText.textContent = s.question;
}

/**
 * Fill the composer with the currently-shown suggestion. Always sets
 * source=players because every built-in suggestion is a "Wer …" question.
 */
function applyCurrentSuggestion() {
    if (currentSuggestionIdx === null) return;
    const s = POLL_SUGGESTIONS[currentSuggestionIdx];
    dom.composerQuestion.value = s.question;
    for (const r of dom.sourceRadios) {
        r.checked = r.value === 'players';
    }
    updateFixedSectionVisibility();
    dom.composerQuestion.focus();
}

/**
 * Walk to the next matching suggestion in the shuffled order. No-op when
 * only one suggestion matches the active filter.
 */
function cycleSuggestion() {
    advanceSuggestion(true);
    renderSuggestionBox();
}

/**
 *
 */
function updateFixedSectionVisibility() {
    const sourceVal = currentSourceValue();
    dom.fixedOptionsSection.classList.toggle('hidden', sourceVal !== 'fixed');
}

/**
 * @returns {'players'|'fixed'}
 */
function currentSourceValue() {
    for (const r of dom.sourceRadios) {
        if (r.checked) return r.value === 'fixed' ? 'fixed' : 'players';
    }
    return 'players';
}

/**
 *
 */
function renderComposerOptionsList() {
    dom.composerOptionsList.innerHTML = '';
    for (const [idx, val] of composerFixedOptions.entries()) {
        const row = document.createElement('div');
        row.className = 'composer-option-row';
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = `Antwort ${idx + 1}`;
        input.setAttribute('aria-label', `Antwort ${idx + 1}`);
        input.value = val;
        input.maxLength = 400;
        input.addEventListener('input', () => {
            composerFixedOptions[idx] = input.value;
        });
        row.append(input);
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'composer-option-remove';
        rm.append(globalThis.symbols.icon('trash', 20));
        rm.title = `Antwort ${idx + 1} entfernen`;
        rm.setAttribute('aria-label', rm.title);
        rm.addEventListener('click', () => {
            composerFixedOptions.splice(idx, 1);
            if (composerFixedOptions.length < 2) {
                while (composerFixedOptions.length < 2) composerFixedOptions.push('');
            }
            renderComposerOptionsList();
        });
        row.append(rm);
        dom.composerOptionsList.append(row);
    }
}

/**
 *
 */
function addComposerOption() {
    if (composerFixedOptions.length >= MAX_REAL_OPTIONS) {
        showMessage(`Mehr als ${MAX_REAL_OPTIONS} Antworten gehen nicht.`, 'info');
        return;
    }
    composerFixedOptions.push('');
    renderComposerOptionsList();
}

/**
 * Build a unique, display-friendly snapshot of currently-connected players for
 * source: "players". Duplicate names get " (2)" / " (3)" suffixes so the host
 * can disambiguate when computing Borda. Each entry also carries its
 * sessionId so the caller can track which sessions are already represented
 * in the poll's option list (used to keep `appendPlayerToActivePoll`
 * idempotent across player_joined / player_reconnected / host_reconnected
 * reconcile).
 * @returns {Array<{label:string, sessionId:string}>}
 */
function snapshotPlayerOptions() {
    const taken = new Set();
    const result = [];
    for (const [sid, p] of hostPlayers.entries()) {
        if (!p.isConnected) continue;
        const label = freeLabel(p.name, taken);
        taken.add(label);
        result.push({ label, sessionId: sid });
        if (result.length >= MAX_REAL_OPTIONS) break;
    }
    return result;
}

/**
 * @param {'players'|'fixed'} source
 * @returns {Array<{label:string, sessionId:string|null}>|null} entries, or
 *   null on validation failure. Fixed-source entries carry a null sessionId.
 */
function collectRealOptions(source) {
    if (source === 'players') {
        const entries = snapshotPlayerOptions();
        if (entries.length < 2) {
            showMessage('Dafür müssen mindestens zwei dabei sein.', 'error');
            return null;
        }
        return entries;
    }
    const labels = composerFixedOptions
        .map((s) => (s || '').trim())
        .filter((s) => s.length > 0)
        .slice(0, MAX_REAL_OPTIONS);
    if (labels.length < 2) {
        showMessage('Schreib mindestens zwei Antworten.', 'error');
        return null;
    }
    const twice = labels.find((label, i) => labels.indexOf(label) !== i);
    if (twice) {
        // The votes for it would be split between the two.
        showMessage(`Die Antwort „${twice}“ steht zweimal da.`, 'error');
        return null;
    }
    return labels.map((label) => ({ label, sessionId: null }));
}

/**
 * Pull and clamp picksPerVoter / revealCount / duration from the composer.
 * @param {number} optionCount
 * @returns {{picks:number, revealCount:number|'all', duration:number}}
 */
function readComposerNumericInputs(optionCount) {
    let picks = Number.parseInt(dom.composerPicks.value, 10);
    if (!Number.isFinite(picks) || picks < 1) picks = 1;
    picks = Math.min(picks, MAX_PICKS_PER_VOTER, optionCount);

    let revealCount;
    if (dom.composerRevealAll.checked) {
        revealCount = 'all';
    } else {
        revealCount = Number.parseInt(dom.composerReveal.value, 10);
        if (!Number.isFinite(revealCount) || revealCount < 1) revealCount = 3;
        revealCount = Math.min(revealCount, optionCount);
    }

    // 0 = untimed: the vote ends by host click or once everyone voted.
    let duration = 0;
    if (!dom.composerUntimed || !dom.composerUntimed.checked) {
        duration = Number.parseInt(dom.composerDuration.value, 10);
        if (!Number.isFinite(duration)) duration = 45;
        duration = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, duration));
    }

    return { picks, revealCount, duration };
}

/**
 * Validate composer inputs, build start_question payload, send it, and
 * transition the host into the live-voting view.
 */
function startVote() {
    const question = (dom.composerQuestion.value || '').trim();
    if (!question) {
        showMessage('Schreib zuerst eine Frage.', 'error');
        dom.composerQuestion.focus();
        return;
    }
    if (question.length > 3000) {
        showMessage('Frage ist zu lang (max. 3000 Zeichen).', 'error');
        return;
    }

    const source = currentSourceValue();
    const entries = collectRealOptions(source);
    if (!entries) return;
    const realOptions = entries.map((e) => e.label);

    const { picks, revealCount, duration } = readComposerNumericInputs(realOptions.length);

    const meta = { picksPerVoter: picks, revealCount, source };
    const options = [encodeMeta(meta), ...realOptions];

    // Per-option validation matches what the server will enforce — fail fast
    // here so the user gets a useful message instead of a silent drop.
    if (options.some((opt) => opt.length > 500)) {
        showMessage('Eine Option ist zu lang (max. 500 Zeichen).', 'error');
        return;
    }
    // Mirror the server's options ceiling so an oversized snapshot (e.g. a
    // very large class voting on themselves) is caught here with a clear
    // message instead of getting silently rejected upstream.
    if (options.length > MAX_REAL_OPTIONS + 1) {
        showMessage(
            `Zu viele Optionen (${options.length - 1}). Maximum: ${MAX_REAL_OPTIONS}.`,
            'error'
        );
        return;
    }

    const payload = {
        type: 'start_question',
        question,
        options,
        index: 0,
        total: 1,
        duration,
        // Secret ballot: the server never tells the host who voted for what.
        anonymous: true,
    };

    // Not queued for later: a vote that silently starts after a reconnect
    // would run without the host tracking it.
    if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
        showMessage('Keine Verbindung. Bitte nach dem Wiederverbinden erneut starten.', 'error');
        return;
    }

    // For source='players', track which sessions are represented in the
    // option list. Used by `appendPlayerToActivePoll` to stay idempotent
    // across player_joined / player_reconnected / host_reconnected reconcile,
    // and to detect reconnecting players who weren't in the original
    // snapshot (e.g. they were disconnected when the poll started, or
    // joined while the host's WS was briefly offline).
    const optionPlayerIds = new Set();
    for (const e of entries) {
        if (e.sessionId) optionPlayerIds.add(e.sessionId);
    }

    hostActivePoll = {
        question,
        options, // full array including meta sentinel at [0]
        realOptions,
        optionPlayerIds,
        picksPerVoter: picks,
        revealCount,
        source,
        duration,
    };
    hostPollEnding = false;
    hostAwaitingBallots = false;
    hostVoters.clear();
    // Queued appends target the previous round's option list — drop them.
    clearAppendQueue();
    // A grace timer from a prior round must not bleed into this one.
    if (hostDisconnectGraceTimeout) {
        clearTimeout(hostDisconnectGraceTimeout);
        hostDisconnectGraceTimeout = null;
    }

    hostWs.send(JSON.stringify(payload));

    // Still off if the last vote was cut short while its ballots were collected.
    dom.endVoteBtn.disabled = false;
    showStep(HOST_STEPS, 'host-voting');
    renderHostVotingView();
    startHostTimer(duration);
}

/**
 * Columns and type size for the options on the board, as large as the space
 * allows: the names of a class in four or five columns, a few places in two.
 * @param {string[]} options
 * @param {number} height - room for all rows, in --u (a 1920 × 1080 screen)
 * @returns {{cols: number, size: number, scrolls: boolean}} size in --u
 */
function optionsLayout(options, height) {
    const n = options.length;
    const longest = Math.max(...options.map((o) => o.length));
    // Whole sentences wrap: one or two columns.
    if (longest > 42) return { cols: n > 5 ? 2 : 1, size: n > 10 ? 32 : 46, scrolls: n > 12 };
    let best = { cols: 1, size: 0 };
    for (const cols of [2, 3, 4, 5, 6]) {
        const rows = Math.ceil(n / cols);
        const width = (1824 - 18 * (cols - 1)) / cols;
        const size = Math.floor(
            Math.min(84, width / (longest * 0.56 + 1.2), (height / rows - 18) / 1.9)
        );
        if (size > best.size) best = { cols, size };
    }
    // Below this nobody can read it from the back row: scroll instead.
    const scrolls = best.size < 28;
    return scrolls ? { cols: 5, size: 30, scrolls } : { ...best, scrolls };
}

/**
 * @param {string} question
 * @returns {'short'|'medium'|'long'} steps of the type size on the board
 */
function questionLength(question) {
    if (question.length <= 60) return 'short';
    return question.length <= 160 ? 'medium' : 'long';
}

/**
 * The running vote on the board: question, what can be chosen, how many have
 * voted. No counts per option: they would sway those who have not voted yet.
 */
function renderHostVotingView() {
    if (!hostActivePoll) return;
    const { question, realOptions } = hostActivePoll;
    dom.hostQuestionDisplay.textContent = question;
    dom.hostQuestionDisplay.dataset.length = questionLength(question);
    const height = { short: 700, medium: 640, long: 460 }[questionLength(question)];
    const { cols, size, scrolls } = optionsLayout(realOptions, height);
    dom.hostLiveOptions.style.setProperty('--cols', String(cols));
    dom.hostLiveOptions.style.setProperty('--size', String(size));
    dom.hostLiveOptions.classList.toggle('scrolls', scrolls);
    dom.hostLiveOptions.replaceChildren(...realOptions.map((o) => make('li', 'poll-option', o)));
    refreshHostVotingProgress();
}

/**
 *
 */
function refreshHostVotingProgress() {
    if (!hostActivePoll) return;
    // Someone who voted and left still counts, else it reads "6 von 5".
    const involved = new Set(hostVoters);
    for (const [sid, p] of hostPlayers) if (p.isConnected) involved.add(sid);
    dom.hostAnswersCount.textContent = String(hostVoters.size);
    dom.hostTotalPlayers.textContent = String(involved.size);
}

/**
 * @param {number} seconds
 */
function startHostTimer(seconds) {
    if (hostTimerInterval) clearInterval(hostTimerInterval);
    clearEndVoteTimeout();
    dom.hostTimerBar.style.width = '100%';
    dom.hostTimerSeconds.textContent = seconds ? String(seconds) : '';
    // Untimed poll: no countdown.
    dom.hostTimerContainer.classList.toggle('hidden', !seconds);
    if (!seconds) return;
    const totalMs = seconds * 1000;
    const start = Date.now();
    hostTimerInterval = setInterval(() => {
        const remaining = Math.max(0, totalMs - (Date.now() - start));
        dom.hostTimerBar.style.width = `${(remaining / totalMs) * 100}%`;
        dom.hostTimerSeconds.textContent = String(Math.ceil(remaining / 1000));
        if (remaining <= 0) {
            clearInterval(hostTimerInterval);
            hostTimerInterval = null;
            // Grace period for last-second submissions to arrive. Bumped to
            // 5 s because the question broadcast can be delayed several
            // seconds on slow mobile networks — a 2 s grace was dropping
            // votes from players whose phones got the question late and
            // submitted right at the edge of the host's countdown.
            // endVote() clears this timer when the vote ends sooner.
            hostEndVoteTimeout = setTimeout(endVote, 5000);
        }
    }, 100);
}

/** Cancel the grace-period endVote() of the countdown, if one is pending. */
function clearEndVoteTimeout() {
    if (hostEndVoteTimeout) {
        clearTimeout(hostEndVoteTimeout);
        hostEndVoteTimeout = null;
    }
}

/**
 * Stop the vote: ask the server for the (secret, shuffled) ballots. Results
 * are computed once they arrive (onBallotsReceived). If the socket is down,
 * the request goes out after reconnect.
 */
function endVote() {
    if (!hostActivePoll || hostPollEnding) return;
    hostPollEnding = true;
    hostAwaitingBallots = true;
    clearAppendQueue();
    if (hostTimerInterval) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
    }
    if (hostDisconnectGraceTimeout) {
        clearTimeout(hostDisconnectGraceTimeout);
        hostDisconnectGraceTimeout = null;
    }
    clearEndVoteTimeout();
    dom.endVoteBtn.disabled = true;
    if (hostWs && hostWs.readyState === WebSocket.OPEN) {
        hostWs.send(JSON.stringify({ type: 'collect_ballots' }));
    } else {
        showMessage('Keine Verbindung — Ergebnisse folgen nach dem Wiederverbinden.', 'info');
    }
}

/**
 * Ballots arrived: compute the Borda podium, send it to players, reveal it.
 * @param {unknown} ballots
 */
function onBallotsReceived(ballots) {
    if (!hostActivePoll || !hostAwaitingBallots) return;
    hostAwaitingBallots = false;
    dom.endVoteBtn.disabled = false;
    const validBallots = Array.isArray(ballots) ? ballots.filter((b) => Array.isArray(b)) : [];
    const podium = computeBordaPodium(hostActivePoll, validBallots);

    // Pack the podium into the `leaderboard` field — it's the only whitelisted
    // slot in send_results that can carry [{name, score}] pairs through the
    // server's relay. The server will replay this to reconnecting players via
    // its `final` snapshot, so we set isFinal: true on every poll result.
    const leaderboard = podium.map((p) => ({ name: p.label, score: p.points }));

    const resultsPayload = {
        type: 'send_results',
        correct: [],
        isFinal: true,
        leaderboard,
    };
    if (hostWs && hostWs.readyState === WebSocket.OPEN) {
        hostWs.send(JSON.stringify(resultsPayload));
    } else {
        hostPendingResults = resultsPayload;
        showMessage('Keine Verbindung — Ergebnisse folgen nach dem Wiederverbinden.', 'info');
    }

    renderHostReveal(podium, validBallots.length);
    showStep(HOST_STEPS, 'host-reveal');
}

/**
 * Borda count over the submitted ballots. Each ballot is a ranked list of
 * raw option indices; we map back to real options (index-1) and award
 * `picksPerVoter - rank` points to each pick from rank 0 to
 * min(ballotLength, picksPerVoter) - 1. Duplicates within a single ballot
 * (rare; player UI prevents them) are de-duped — only the first occurrence
 * of a given pick scores.
 * @param {object} poll
 * @param {number[][]} ballots
 * @returns {Array<{label:string, points:number, mentions:number, rank:number}>}
 */
function computeBordaPodium(poll, ballots) {
    const realOpts = poll.realOptions;
    const N = poll.picksPerVoter;
    const scores = Array.from({ length: realOpts.length }).fill(0);
    const mentions = Array.from({ length: realOpts.length }).fill(0);

    for (const ballot of ballots) {
        const seen = new Set();
        const ranks = ballot.slice(0, N);
        for (const [rank, rawIdx] of ranks.entries()) {
            const realIdx = rawIdx - 1;
            if (!Number.isInteger(realIdx) || realIdx < 0 || realIdx >= realOpts.length) continue;
            if (seen.has(realIdx)) continue;
            seen.add(realIdx);
            // Borda weight: rank-1 = N points, rank-N = 1 point.
            scores[realIdx] += N - rank;
            mentions[realIdx]++;
        }
    }

    const ranked = realOpts.map((label, i) => ({
        label,
        points: scores[i],
        mentions: mentions[i],
    }));
    // Sort by points desc, breaking remaining order ties alphabetically. Mentions
    // alone aren't a tiebreaker for the *rank* — entries with the same Borda
    // points share a rank even if mention counts differ.
    ranked.sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        return a.label.localeCompare(b.label, 'de');
    });
    assignCompetitionRanks(ranked);

    // Tie-respecting cutoff: include every entry whose competition rank is
    // <= revealCount. For revealCount=3 with [10,10,8] the result is [1,1,3]
    // (3 entries); with [10,8,8,8] it's [1,2,2,2] (all 4 entries, since the
    // tied trio all carry rank 2 ≤ 3).
    if (poll.revealCount === 'all') return ranked;
    // Nobody is put on the board with 0 votes: after a clear winner the whole
    // rest of the class shared "place 2". For typed answers a 0 is information,
    // as long as anyone voted at all.
    const zeroIsShown = poll.source === 'fixed' && ballots.length > 0;
    return ranked.filter((e) => e.rank <= poll.revealCount && (e.points > 0 || zeroIsShown));
}

/**
 * Walk a points-sorted array and assign competition-style ranks (1, 1, 3, 4, 4, 6).
 * Mutates each entry to add a `rank` field.
 * @param {Array<{points:number, rank?:number}>} sorted
 */
function assignCompetitionRanks(sorted) {
    let currentRank = 0;
    let lastPoints = null;
    for (const [i, entry] of sorted.entries()) {
        if (lastPoints === null || entry.points !== lastPoints) {
            currentRank = i + 1;
            lastPoints = entry.points;
        }
        entry.rank = currentRank;
    }
}

/**
 * How the numbers in the result come about.
 * @param {number} picks - favourites per person
 * @returns {string}
 */
function countingRule(picks) {
    if (picks === 1) return 'Geheim abgestimmt, eine Stimme pro Person.';
    return `Geheim abgestimmt. Platz 1 zählt ${inWords(picks)} Punkte, Platz ${picks} einen.`;
}

/**
 * The result list, the same on the board and on the phones. The places appear
 * from the last one up; with many of them only the top ones take turns.
 * @param {HTMLElement} list
 * @param {Array<{label: string, points: number, rank: number, mentions?: number}>} entries
 * @param {{single: boolean, unit: [string, string]}} look - single: only the
 *   winner was asked for; unit: singular and plural of what is counted
 */
function fillResultList(list, entries, { single, unit }) {
    const best = Math.max(1, ...entries.map((e) => e.points));
    const turns = Math.min(entries.length, 8);
    list.classList.toggle('single-result', single);
    list.toggleAttribute('data-many', entries.length > 5);
    if (entries.length === 0) {
        list.replaceChildren(make('li', 'no-votes', 'Es wurde nicht abgestimmt.'));
        return;
    }
    list.replaceChildren(
        ...entries.map((entry, i) => {
            const li = make('li', `rank-${entry.rank}`);
            li.style.setProperty('--turn', String(Math.max(0, turns - 1 - i) + (i === 0 ? 1 : 0)));
            const bar = make('span', 'podium-bar');
            bar.append(make('i'));
            bar.style.setProperty('--share', String((entry.points / best) * 100));
            const words = entry.points === 1 ? unit[0] : unit[1];
            const score = make('span', 'podium-score', String(entry.points));
            score.append(single ? ` ${words}` : make('span', 'sr-only', ` ${words}`));
            if (entry.mentions !== undefined) score.title = `${entry.mentions}× gewählt`;
            li.append(
                make('span', 'podium-rank', String(entry.rank)),
                make('span', 'podium-name', entry.label),
                bar,
                score
            );
            return li;
        })
    );
}

/**
 * @param {number} picks - favourites per person
 * @returns {[string, string]} what the numbers count: votes, or points when
 *   the order of several favourites matters
 */
function countedUnit(picks) {
    return picks === 1 ? ['Stimme', 'Stimmen'] : ['Punkt', 'Punkte'];
}

/**
 * @param {Array<{label:string, points:number, mentions:number, rank:number}>} podium
 * @param {number} totalBallots
 */
function renderHostReveal(podium, totalBallots) {
    if (!hostActivePoll) return;
    const { question, picksPerVoter, revealCount } = hostActivePoll;
    dom.hostRevealQuestion.textContent = question;
    dom.hostRevealQuestion.dataset.length =
        podium.length > 5 && question.length <= 160 ? 'medium' : questionLength(question);
    fillResultList(dom.hostPodiumList, podium, {
        single: revealCount === 1,
        unit: countedUnit(picksPerVoter),
    });
    // Someone may have voted and left since.
    const connected = [...hostPlayers.values()].filter((p) => p.isConnected).length;
    const present = Math.max(connected, totalBallots);
    dom.hostRevealTurnout.textContent = `${totalBallots} von ${present} haben abgestimmt`;
    dom.hostRevealMeta.textContent = countingRule(picksPerVoter);
}

/**
 * From reveal → back to composer for the next question.
 */
function nextQuestion() {
    hostActivePoll = null;
    hostPollEnding = false;
    hostAwaitingBallots = false;
    hostVoters.clear();
    // Clear the just-used question text so the next suggestion can shine
    // through cleanly. picksPerVoter / revealCount / duration stay so the
    // host can iterate quickly with the same parameters.
    dom.composerQuestion.value = '';
    openComposer();
}

/**
 * Host terminates the session entirely.
 */
async function endSession() {
    const ok = await uiConfirm('Umfrage beenden? Alle verlassen dann den Raum.', {
        confirmText: 'Beenden',
        danger: true,
    });
    if (!ok) return;
    hostSuppressReconnect = true;
    if (hostWs && hostWs.readyState === WebSocket.OPEN) {
        hostWs.send(JSON.stringify({ type: 'terminate' }));
    }
    hardResetHost();
}

/**
 *
 */
function hardResetHost() {
    hostSuppressReconnect = true;
    if (hostTimerInterval) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
    }
    clearEndVoteTimeout();
    hostHeartbeat = stopHeartbeat(hostHeartbeat);
    if (hostWs) {
        try {
            hostWs.close();
        } catch {
            /* ignore */
        }
    }
    hostWs = null;
    hostRoomId = null;
    hostSessionId = null;
    hostActivePoll = null;
    hostPollEnding = false;
    hostAwaitingBallots = false;
    hostPendingResults = null;
    hostPlayers.clear();
    hostVoters.clear();
    hostRoomLocked = false;
    hostJoinRequests.clear();
    clearAppendQueue();
    suggestionOrder = [];
    suggestionCursor = 0;
    currentSuggestionIdx = null;
    activeSession.clear();
    showTopView('role-selection');
    refreshReconnectButtons();
}

/* ============================================================================
 * Player: lifecycle
 * ============================================================================ */

/**
 * Open the join view (used when the user clicks "Umfrage beitreten").
 */
function openPlayerJoin() {
    showTopView('player-view');
    showStep(PLAYER_STEPS, 'join-form');
    // Auto-fill room code from ?room= if present.
    const params = new URLSearchParams(globalThis.location.search);
    const roomParam = (params.get('room') || '').toUpperCase();
    if (roomParam && dom.roomCodeInput) {
        dom.roomCodeInput.value = roomParam;
    }
    dom.playerNameInput.focus();
}

/**
 * Player submits the join form.
 */
async function submitJoin() {
    if (playerJoining) return;
    if (
        playerWs &&
        (playerWs.readyState === WebSocket.OPEN || playerWs.readyState === WebSocket.CONNECTING)
    ) {
        return;
    }
    const code = (dom.roomCodeInput.value || '').replaceAll(/\s/g, '').toUpperCase();
    const typedName = (dom.playerNameInput.value || '').trim();
    const name = sanitizePlayerName(typedName);
    if (code.length < 3) {
        showMessage('Bitte gib einen gültigen Raum-Code ein.', 'error');
        return;
    }
    if (!name) {
        showMessage(
            typedName
                ? 'Bitte gib einen Namen aus Buchstaben oder Ziffern ein – Emojis sind nicht erlaubt.'
                : 'Bitte gib einen Namen ein.',
            'error'
        );
        return;
    }
    playerRoomCode = code;
    playerName = name;
    playerWsReconnectAttempts = 0;
    playerSuppressReconnect = false;

    playerJoining = true;
    dom.joinBtn.disabled = true;
    let ws;
    try {
        ws = await connectWithRetry(WS_URL);
    } catch {
        showMessage('Server nicht erreichbar.', 'error');
        return;
    } finally {
        playerJoining = false;
        dom.joinBtn.disabled = false;
    }
    attachPlayerWsHandlers(ws);
    ws.send(
        JSON.stringify({
            type: 'join',
            roomCode: playerRoomCode,
            playerName: playerName,
        })
    );
}

/**
 * Reconnect a player after a page reload using saved session. Routes through
 * the unified reconnect logic so brief outages don't strand the user.
 * @param {{roomId:string, sessionId:string, name?:string}} info
 */
function initPlayerReconnect(info) {
    playerRoomCode = info.roomId;
    playerSessionId = info.sessionId;
    playerName = info.name || 'Gast';
    showTopView('player-view');
    showStep(PLAYER_STEPS, 'player-waiting');
    dom.playerNameDisplay.textContent = `Gleich bist du wieder drin, ${playerName}.`;
    dom.playerWaitingStatus.textContent = 'Verbindung wird aufgebaut …';
    // Suppress page-level back arrow during the brief reconnect window so
    // an accidental tap doesn't pull the player out before the WS lands.
    document.body.classList.add('player-in-game');
    playerWsReconnectAttempts = 0;
    playerSuppressReconnect = false;
    reconnectPlayerWs();
}

/**
 * @param {WebSocket} ws
 */
function attachPlayerWsHandlers(ws) {
    playerWs = ws;
    ws.addEventListener('message', (ev) => {
        // See attachHostWsHandlers — credit this socket's own heartbeat state
        // and ignore frames from a socket that has been replaced.
        markAlive(ws);
        if (ws !== playerWs) return;
        let msg;
        try {
            msg = JSON.parse(ev.data);
        } catch {
            return;
        }
        handlePlayerMessage(msg);
    });

    playerHeartbeat = stopHeartbeat(playerHeartbeat);
    playerHeartbeat = startHeartbeat(ws);

    ws.addEventListener('close', (ev) => {
        // Ignore stale close events from a previous WS instance we've
        // already replaced — see the matching comment on the host side.
        if (ws !== playerWs) return;
        logger.log('Player WS closed');
        playerHeartbeat = stopHeartbeat(playerHeartbeat);
        if (ev.code === CLOSE_SESSION_REPLACED) {
            // This seat is now open in another tab or device. Don't fight
            // over it (and keep the saved session for that tab).
            playerSuppressReconnect = true;
            dom.playerWaitingStatus.textContent =
                'Du bist jetzt in einem anderen Fenster verbunden.';
            showMessage('Du bist jetzt in einem anderen Fenster verbunden.', 'info');
            return;
        }
        reconnectPlayerWs();
    });

    ws.addEventListener('error', (err) => {
        logger.error('Player WS error:', err);
    });
}

/**
 * Single source of truth for player reconnect attempts. Called from the
 * close handler, the `online` event, and the manual reconnect button.
 * Guards keep concurrent invocations from racing; a failed connect
 * schedules another attempt instead of giving up.
 */
async function reconnectPlayerWs() {
    if (playerReconnecting || playerJoining) return;
    if (playerSuppressReconnect) return;
    // `playerSessionId` only exists once the server has answered our join.
    // Requiring it here stranded anyone whose socket died inside that handshake
    // window: no retry, no error, just a join button that did nothing. A room
    // code and a name are enough to retry — the server treats a join without a
    // session id as a fresh one.
    if (!playerRoomCode || !playerName) return;
    if (playerWs && playerWs.readyState === WebSocket.OPEN) return;
    if (playerWsReconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        showMessage('Verbindung zur Umfrage verloren. Bitte lade die Seite neu.', 'error');
        return;
    }
    playerReconnecting = true;
    playerWsReconnectAttempts++;
    showMessage(
        `Verbindung unterbrochen. Neuer Versuch ${playerWsReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}…`,
        'info'
    );
    let connectedWs;
    try {
        connectedWs = await connectWithRetry(WS_URL);
    } catch {
        playerReconnecting = false;
        if (playerSuppressReconnect) return;
        // Schedule another attempt instead of giving up.
        const delay = reconnectBackoffMs(playerWsReconnectAttempts);
        setTimeout(reconnectPlayerWs, delay);
        return;
    }
    playerReconnecting = false;
    if (playerSuppressReconnect || !playerRoomCode) {
        // Left the room while the connection was being made.
        connectedWs.close();
        return;
    }
    attachPlayerWsHandlers(connectedWs);
    const joinPayload = {
        type: 'join',
        roomCode: playerRoomCode,
        playerName: playerName,
    };
    if (playerSessionId) joinPayload.sessionId = playerSessionId;
    playerWs.send(JSON.stringify(joinPayload));
    // Counter resets to 0 in the 'joined' message handler.
}

/**
 * Player-side message dispatcher.
 * @param {object} msg
 */
function handlePlayerMessage(msg) {
    switch (msg.type) {
        case 'joined': {
            playerSessionId = msg.sessionId;
            // Reset the reconnect budget — a flaky mobile connection that
            // reconnects many times across a long poll would otherwise burn
            // through MAX_RECONNECT_ATTEMPTS and stop trying.
            playerWsReconnectAttempts = 0;
            playerRoomWaitRetries = 0;
            if (typeof msg.playerName === 'string') playerName = msg.playerName;
            saveActiveSession('player', playerRoomCode, playerSessionId, { name: playerName });

            // If the server replayed an active question via the join response,
            // the next message will be the question payload itself; we just
            // need to land on the waiting view in the meantime.
            showStep(PLAYER_STEPS, 'player-waiting');
            dom.playerNameDisplay.textContent = `Du bist drin, ${playerName}!`;
            dom.playerWaitingStatus.textContent = msg.isReconnect
                ? 'Wieder verbunden. Gleich kommt die nächste Frage.'
                : 'Gleich kommt die erste Frage.';
            // Suppress page-level navigation while the player is in the room.
            document.body.classList.add('player-in-game');
            break;
        }
        case 'question': {
            onQuestionReceived(msg);
            break;
        }
        case 'option_appended': {
            onOptionAppended(msg);
            break;
        }
        case 'result': {
            onResultReceived(msg);
            break;
        }
        case 'quiz_terminated': {
            showMessage('Die Umfrage ist zu Ende.', 'info');
            hardResetPlayer();
            break;
        }
        case 'join_pending': {
            // Locked room: wait at the door until the host decides.
            showStep(PLAYER_STEPS, 'player-waiting');
            dom.playerNameDisplay.textContent = `Du hast angeklopft, ${playerName}.`;
            dom.playerWaitingStatus.textContent =
                'Der Raum ist gesperrt. Warte, bis die Lehrkraft dich hereinlässt.';
            document.body.classList.add('player-in-game');
            break;
        }
        case 'name_changed': {
            if (typeof msg.name !== 'string' || !msg.name) break;
            playerName = msg.name;
            saveActiveSession('player', playerRoomCode, playerSessionId, { name: playerName });
            dom.playerNameDisplay.textContent = `Du bist drin, ${playerName}!`;
            showMessage(`Die Lehrkraft hat deinen Namen geändert: ${playerName}`, 'info');
            break;
        }
        case 'server_restarting': {
            dom.playerWaitingStatus.textContent = 'Server startet neu – gleich geht es weiter …';
            break;
        }
        case 'error': {
            handlePlayerError(msg);
            break;
        }
        // Lobby music / categories / etc. — ignored.
        default: {
            break;
        }
    }
}

/**
 * Only join failures end the session; everything else is a toast.
 * @param {{code?: string, message?: string}} msg
 */
function handlePlayerError(msg) {
    // A known seat whose room is gone: most likely the server just restarted
    // and the host has not restored the room yet. Keep asking for a while
    // instead of throwing the player out.
    const roomMayComeBack =
        msg.code === 'ROOM_NOT_FOUND' &&
        !!playerSessionId &&
        playerRoomWaitRetries < ROOM_WAIT_MAX_RETRIES;
    if (roomMayComeBack) {
        playerRoomWaitRetries++;
        dom.playerWaitingStatus.textContent =
            'Warte auf die Lehrkraft – Raum wird wiederhergestellt …';
        const socket = playerWs;
        setTimeout(() => {
            if (socket !== playerWs || socket.readyState !== WebSocket.OPEN) return;
            socket.send(
                JSON.stringify({
                    type: 'join',
                    roomCode: playerRoomCode,
                    playerName,
                    sessionId: playerSessionId,
                })
            );
        }, ROOM_WAIT_RETRY_MS);
        return;
    }
    if (msg.code === 'ROOM_NOT_FOUND' || FATAL_JOIN_CODES.has(msg.code)) {
        showMessage(msg.message || 'Beitritt nicht möglich.', 'error');
        hardResetPlayer();
        return;
    }
    if (msg.code === 'RATE_LIMITED' || msg.code === 'ALREADY_JOINED') return;
    showMessage(msg.message || 'Unbekannter Fehler', 'error');
}

/**
 * @param {object} msg
 */
function onQuestionReceived(msg) {
    const options = Array.isArray(msg.options) ? msg.options : [];
    if (options.length < 2) {
        showMessage('Ungültige Umfrage-Daten empfangen.', 'error');
        return;
    }
    const meta = decodeMeta(options[0]);
    if (!meta) {
        // This room is running a quiz, not a poll. Refuse loudly rather than
        // silently render a malformed picker.
        showMessage('Dieser Raum ist keine Umfrage. Bitte tritt über quiz.html bei.', 'error');
        return;
    }
    playerCurrentMeta = meta;
    playerCurrentAnonymous = msg.anonymous === true;
    playerOptionIndexBase = 1;
    playerDisplayOptions = options.slice(1);
    playerCurrentQuestion = msg.question || '';
    playerSelectedRanks = keptPicks();
    playerHasSubmitted = msg.alreadySubmitted === true;
    saveBallot();
    if (playerHasSubmitted) {
        renderSubmittedView();
        return;
    }

    renderVoteView();
    // duration 0 = untimed poll (server sends remaining: null).
    let remaining = 0;
    if (typeof msg.remaining === 'number') remaining = Math.max(0.1, msg.remaining);
    else if (msg.duration) remaining = Number(msg.duration) || 0;
    startPlayerTimer(remaining);
}

/**
 * Server broadcast that the host added a new option to the active poll
 * (typically: a late-joiner's name in a `source: 'players'` poll). Append
 * to our local display list and re-render the rank picker if we're still
 * voting. Previously-submitted ballots aren't affected — their indices
 * point at the same options as before since we only append, never insert.
 * @param {object} msg
 */
function onOptionAppended(msg) {
    if (typeof msg.option !== 'string' || !msg.option) return;
    if (!Array.isArray(playerDisplayOptions)) return;
    playerDisplayOptions.push(msg.option);
    // Re-render only if the player is currently in the voting view.
    // Submitted view: their picks are already in; new option is irrelevant.
    // Reveal view: too late, results are computed.
    if (dom.playerVote && !dom.playerVote.classList.contains('hidden')) {
        renderRankPicker();
    }
}

/**
 *
 */
function renderVoteView() {
    showStep(PLAYER_STEPS, 'player-vote');
    dom.playerQuestionText.textContent = playerCurrentQuestion;
    dom.playerVoteHint.textContent = playerCurrentAnonymous
        ? 'Geheim: Niemand sieht, wie du stimmst.'
        : '';
    renderRankPicker();
}

/**
 * The options as one list: a tap gives the next place, another tap takes it
 * back. With a single favourite a tap simply moves the choice.
 */
function renderRankPicker() {
    const cap = Math.min(playerCurrentMeta.picksPerVoter, playerDisplayOptions.length);
    const isFull = playerSelectedRanks.length >= cap;
    const longest = Math.max(...playerDisplayOptions.map((o) => o.length));
    dom.rankOptions.classList.toggle('in-two', playerDisplayOptions.length > 8 && longest <= 16);

    const hadFocus = dom.rankOptions.contains(document.activeElement)
        ? document.activeElement.dataset.index
        : null;
    dom.rankOptions.replaceChildren(
        ...playerDisplayOptions.map((label, i) => {
            const rawIdx = i + playerOptionIndexBase;
            const place = playerSelectedRanks.indexOf(rawIdx);
            const picked = place !== -1;
            const btn = make('button', `choice${picked ? ' picked' : ''}`);
            btn.type = 'button';
            btn.dataset.index = String(rawIdx);
            btn.disabled = isFull && !picked && cap > 1;
            btn.setAttribute('aria-pressed', String(picked));
            const mark = make('span', 'choice-rank');
            if (picked && cap === 1) mark.append(globalThis.symbols.icon('check', 18, 3.2));
            else if (picked) mark.textContent = String(place + 1);
            btn.append(mark, make('span', '', label));
            btn.addEventListener('click', () => {
                if (picked) playerSelectedRanks.splice(place, 1);
                else if (cap === 1) playerSelectedRanks = [rawIdx];
                else playerSelectedRanks.push(rawIdx);
                saveBallot();
                renderRankPicker();
            });
            return btn;
        })
    );
    if (hadFocus) dom.rankOptions.querySelector(`[data-index="${hadFocus}"]`)?.focus();
    renderVoteBar(cap);
}

/**
 * The button says what to do next. In a long list the chosen ones may have
 * scrolled away, so they are repeated above it.
 * @param {number} cap - favourites per person
 */
function renderVoteBar(cap) {
    const picks = playerSelectedRanks.map((rawIdx) => optionLabel(rawIdx));
    dom.submitVoteBtn.disabled = picks.length === 0;
    if (picks.length === 0) {
        dom.submitVoteBtn.textContent =
            cap === 1 ? 'Tippe deinen Favoriten an' : `Tippe bis zu ${inWords(cap)} Favoriten an`;
        dom.voteSummary.textContent = cap === 1 ? '' : 'Der erste zählt am meisten.';
        return;
    }
    dom.submitVoteBtn.textContent = 'Stimme abgeben';
    let summary = 'Nach dem Abgeben steht deine Wahl fest.';
    if (playerDisplayOptions.length > 8) {
        summary = cap === 1 ? picks[0] : picks.map((label, i) => `${i + 1}. ${label}`).join(', ');
    }
    dom.voteSummary.textContent = summary;
}

/**
 * @param {number} rawIdx - index into the question's raw options
 * @returns {string}
 */
function optionLabel(rawIdx) {
    return playerDisplayOptions[rawIdx - playerOptionIndexBase] || '?';
}

/**
 *
 */
function submitVote() {
    if (playerHasSubmitted) return;
    if (!playerWs || playerWs.readyState !== WebSocket.OPEN) {
        showMessage('Keine Verbindung. Versuche es erneut.', 'error');
        return;
    }
    if (playerSelectedRanks.length === 0) {
        showMessage('Tippe zuerst etwas an.', 'error');
        return;
    }
    playerWs.send(
        JSON.stringify({
            type: 'submit_answer',
            answerData: [...playerSelectedRanks],
        })
    );
    playerHasSubmitted = true;
    saveBallot();
    renderSubmittedView();
    stopPlayerTimer();
}

/**
 *
 */
function renderSubmittedView() {
    showStep(PLAYER_STEPS, 'player-submitted');
    renderPicksEcho(dom.submittedPicksEcho, playerSelectedRanks);
}

/**
 * @param {object} msg
 */
function onResultReceived(msg) {
    stopPlayerTimer();
    showStep(PLAYER_STEPS, 'player-reveal');
    const kept = loadBallot();
    if (!playerCurrentMeta && kept) {
        // Reloaded on the result: the server sends the places, not the question.
        playerCurrentMeta = kept.meta;
        playerCurrentQuestion = kept.question;
        playerDisplayOptions = [];
        for (const [rawIdx, label] of kept.picks) {
            playerDisplayOptions[rawIdx - playerOptionIndexBase] = label;
        }
        playerSelectedRanks = kept.picks.map(([rawIdx]) => rawIdx);
        playerHasSubmitted = kept.isSent === true;
    }
    saveBallot(true);
    dom.playerRevealQuestion.textContent = playerCurrentQuestion;
    const leaderboard = Array.isArray(msg.leaderboard) ? msg.leaderboard : [];
    // The server's whitelist drops anything beyond {name, score} on each entry,
    // so the host can't ship pre-computed ranks. Recompute them client-side
    // from the score values — the leaderboard arrives already sorted desc.
    const withPoints = leaderboard.map((entry) => ({
        label: entry.name || '?',
        points: Number.isFinite(Number(entry.score)) ? Number(entry.score) : 0,
    }));
    assignCompetitionRanks(withPoints);
    fillResultList(dom.playerPodiumList, withPoints, {
        single: playerCurrentMeta?.revealCount === 1,
        unit: countedUnit(playerCurrentMeta?.picksPerVoter),
    });
    renderPicksEcho(dom.playerPicksEcho, playerHasSubmitted ? playerSelectedRanks : []);
}

/**
 * The own vote, folded up: it is secret, and the neighbours look on.
 * @param {HTMLDetailsElement} target
 * @param {number[]} picks
 */
function renderPicksEcho(target, picks) {
    // After a reload the picks may be gone from this tab (they are never stored
    // anywhere else); the server still counted the vote.
    target.classList.toggle('hidden', picks.length === 0);
    target.open = false;
    const summary = make('summary', '', 'Deine Wahl ansehen');
    summary.append(globalThis.symbols.icon('down', 18));
    const list = make('ol');
    list.append(...picks.map((rawIdx) => make('li', '', optionLabel(rawIdx))));
    target.replaceChildren(summary, list);
}

/**
 * @param {number} seconds
 */
function startPlayerTimer(seconds) {
    if (playerTimerInterval) clearInterval(playerTimerInterval);
    dom.playerTimerBar.style.width = '100%';
    dom.playerTimerSeconds.textContent = String(Math.ceil(seconds));
    // Untimed poll: no countdown and no auto-submit.
    dom.playerTimerContainer.classList.toggle('hidden', !seconds);
    if (!seconds) return;
    const totalMs = Math.max(1, seconds * 1000);
    const start = Date.now();
    playerTimerInterval = setInterval(() => {
        const remaining = Math.max(0, totalMs - (Date.now() - start));
        dom.playerTimerBar.style.width = `${(remaining / totalMs) * 100}%`;
        dom.playerTimerSeconds.textContent = String(Math.ceil(remaining / 1000));
        if (remaining <= 0) {
            clearInterval(playerTimerInterval);
            playerTimerInterval = null;
            // Auto-submit whatever the player has ranked (could be empty). The
            // host's grace period gives this a couple of seconds to arrive.
            if (!playerHasSubmitted && playerSelectedRanks.length > 0) {
                submitVote();
            }
        }
    }, 100);
}

/**
 *
 */
function stopPlayerTimer() {
    if (playerTimerInterval) {
        clearInterval(playerTimerInterval);
        playerTimerInterval = null;
    }
    if (dom.playerTimerBar) dom.playerTimerBar.style.width = '0%';
}

/**
 *
 */
function hardResetPlayer() {
    playerSuppressReconnect = true;
    stopPlayerTimer();
    playerHeartbeat = stopHeartbeat(playerHeartbeat);
    if (playerWs) {
        try {
            playerWs.close();
        } catch {
            /* ignore */
        }
    }
    playerWs = null;
    playerRoomCode = null;
    playerSessionId = null;
    playerName = null;
    playerCurrentMeta = null;
    playerDisplayOptions = [];
    playerSelectedRanks = [];
    playerHasSubmitted = false;
    playerJoining = false;
    playerRoomWaitRetries = 0;
    // Restore page-level navigation (back arrow) now that the player has
    // explicitly left the room.
    document.body.classList.remove('player-in-game');
    activeSession.clear();
    clearLastPicks();
    showTopView('role-selection');
    refreshReconnectButtons();
}

/* ============================================================================
 * Reconnect-button visibility
 * ============================================================================ */

/**
 * Show "Reconnect" CTAs in role-selection when an unfinished session exists.
 */
function refreshReconnectButtons() {
    const sess = activeSession.load();
    if (!sess) {
        dom.reconnectHostBtn.classList.add('hidden');
        dom.reconnectPlayerBtn.classList.add('hidden');
        return;
    }
    if (sess.role === 'host') {
        dom.reconnectHostBtn.classList.remove('hidden');
        dom.reconnectPlayerBtn.classList.add('hidden');
    } else if (sess.role === 'player') {
        dom.reconnectPlayerBtn.classList.remove('hidden');
        dom.reconnectHostBtn.classList.add('hidden');
    }
}

/* ============================================================================
 * Boot
 * ============================================================================ */

document.addEventListener('DOMContentLoaded', () => {
    collectDom();

    dom.hostBtn.addEventListener('click', initHost);
    dom.playerBtn.addEventListener('click', openPlayerJoin);
    dom.reconnectHostBtn.addEventListener('click', () => {
        const sess = activeSession.load();
        if (sess && sess.role === 'host') initHostReconnect(sess);
    });
    dom.reconnectPlayerBtn.addEventListener('click', () => {
        const sess = activeSession.load();
        if (sess && sess.role === 'player') initPlayerReconnect(sess);
    });

    dom.showComposerBtn.addEventListener('click', openComposer);
    for (const r of dom.sourceRadios) {
        r.addEventListener('change', updateFixedSectionVisibility);
    }
    dom.addOptionBtn.addEventListener('click', addComposerOption);
    if (dom.applySuggestionBtn) {
        dom.applySuggestionBtn.addEventListener('click', applyCurrentSuggestion);
    }
    if (dom.cycleSuggestionBtn) {
        dom.cycleSuggestionBtn.addEventListener('click', cycleSuggestion);
    }
    if (dom.composerQuestion) {
        dom.composerQuestion.addEventListener('input', refreshSuggestionForInput);
    }
    dom.composerRevealAll.addEventListener('change', () => {
        dom.composerReveal.disabled = dom.composerRevealAll.checked;
    });
    if (dom.composerUntimed) {
        dom.composerUntimed.addEventListener('change', () => {
            dom.composerDuration.disabled = dom.composerUntimed.checked;
        });
    }
    if (dom.roomLockBtn) dom.roomLockBtn.addEventListener('click', toggleRoomLock);
    dom.startVoteBtn.addEventListener('click', startVote);
    dom.backToLobbyBtn.addEventListener('click', () => showStep(HOST_STEPS, 'host-lobby'));
    dom.composerPicks.addEventListener('input', updatePicksNote);
    dom.endVoteBtn.addEventListener('click', endVote);
    dom.nextQuestionBtn.addEventListener('click', nextQuestion);
    dom.endSessionBtn.addEventListener('click', endSession);

    dom.joinBtn.addEventListener('click', submitJoin);
    dom.roomCodeInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        // The phone keyboard's "Weiter" goes on to the name, like in the quiz;
        // with no name yet it used to answer with an error toast.
        if (!dom.playerNameInput.value.trim()) {
            e.preventDefault();
            dom.playerNameInput.focus();
            return;
        }
        submitJoin();
    });
    dom.playerNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitJoin();
    });
    dom.submitVoteBtn.addEventListener('click', submitVote);

    // QR modal: clicking the small QR enlarges it for the room.
    if (dom.qrcodeEl) {
        const openQrModal = () => {
            if (!hostRoomId) return;
            dom.qrModalOverlay.classList.remove('hidden');
            dom.qrModalClose?.focus();
        };
        dom.qrcodeEl.addEventListener('click', openQrModal);
        dom.qrcodeEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQrModal();
            }
        });
    }
    if (dom.qrModalClose) {
        dom.qrModalClose.addEventListener('click', () => {
            dom.qrModalOverlay.classList.add('hidden');
        });
    }
    if (dom.qrModalOverlay) {
        dom.qrModalOverlay.addEventListener('click', (e) => {
            if (e.target === dom.qrModalOverlay) {
                dom.qrModalOverlay.classList.add('hidden');
            }
        });
    }
    document.addEventListener('keydown', (e) => {
        if (
            e.key === 'Escape' &&
            dom.qrModalOverlay &&
            !dom.qrModalOverlay.classList.contains('hidden')
        ) {
            dom.qrModalOverlay.classList.add('hidden');
            dom.qrcodeEl?.focus();
        }
    });

    renderComposerOptionsList();
    refreshReconnectButtons();

    // Auto-reconnect on page reload. Priority:
    //   1. ?room=XXXX pointing at a *different* room than the saved player
    //      session → respect the URL. A shared invite is an explicit
    //      "join this room" intent; silently reconnecting to the old one
    //      would override the user's choice.
    //   2. Saved player session → silent reconnect. Players reload mid-game
    //      and just need to be back where they were.
    //   3. ?room=XXXX URL param otherwise → player join form, also in the
    //      browser that hosts the poll. Its host session is kept.
    //   4. Saved host session → stay on role-selection with the reconnect
    //      CTA highlighted. The host has to make an explicit choice between
    //      resuming the existing poll and starting a new one, so we don't
    //      auto-reconnect them — refreshReconnectButtons() above already
    //      surfaced the button.
    //   5. Fall through to role-selection.
    const initialParams = new URLSearchParams(globalThis.location.search);
    const bootSession = activeSession.load();
    const roomFromUrl = (initialParams.get('room') || '').toUpperCase();
    const bootRoomId = bootSession ? (bootSession.roomId || '').toUpperCase() : '';
    const urlOverridesSession =
        roomFromUrl && bootSession && bootSession.role === 'player' && roomFromUrl !== bootRoomId;

    if (urlOverridesSession) {
        activeSession.clear();
        refreshReconnectButtons();
        openPlayerJoin();
    } else if (bootSession && bootSession.role === 'player') {
        initPlayerReconnect(bootSession);
    } else if (roomFromUrl) {
        openPlayerJoin();
    }

    // When a backgrounded tab comes back to foreground, setInterval-based
    // keepalives may have been throttled (browsers commonly clamp to 1/min
    // in hidden tabs) — long enough for a proxy idle timeout to bite.
    // Two things to do on each foreground transition:
    //  1. Fire an immediate keepalive on still-open sockets to refresh the
    //     path before the 25 s tick.
    //  2. Actively probe any non-OPEN socket: mobile networks sometimes drop
    //     the TCP connection without ever firing a `close` event, so the
    //     auto-reconnect chain may not have kicked in. Trigger it ourselves.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        pingNow(hostWs);
        pingNow(playerWs);
        if (
            playerRoomCode &&
            playerName &&
            !playerSuppressReconnect &&
            !playerReconnecting &&
            (!playerWs || playerWs.readyState !== WebSocket.OPEN)
        ) {
            reconnectPlayerWs();
        }
        if (
            hostRoomId &&
            hostSessionId &&
            !hostSuppressReconnect &&
            !hostReconnecting &&
            (!hostWs || hostWs.readyState !== WebSocket.OPEN)
        ) {
            reconnectHostWs();
        }
    });

    // Mobile networks frequently drop the WebSocket without the browser
    // noticing; the close event can take a full heartbeat cycle to fire.
    // When the OS reports the network coming back, kick off a reconnect
    // immediately instead of waiting for the next backoff tick. The
    // in-flight guards inside reconnectPlayerWs/reconnectHostWs make this
    // safe to call even if a reconnect is already running.
    globalThis.addEventListener('online', () => {
        if (
            playerRoomCode &&
            playerName &&
            !playerSuppressReconnect &&
            !playerReconnecting &&
            (!playerWs || playerWs.readyState !== WebSocket.OPEN)
        ) {
            // Restored network gets a fresh attempt budget.
            playerWsReconnectAttempts = 0;
            reconnectPlayerWs();
        }
        if (
            hostRoomId &&
            hostSessionId &&
            !hostSuppressReconnect &&
            !hostReconnecting &&
            (!hostWs || hostWs.readyState !== WebSocket.OPEN)
        ) {
            hostWsReconnectAttempts = 0;
            reconnectHostWs();
        }
    });
});
