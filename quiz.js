// Connection plumbing shared with poll.js (see ws-client.js).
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
} = globalThis.wsClient;

// --- Utility functions ---
/**
 * Displays a simple message to the user.
 * @param {string} message - The message to display.
 * @param {string} type - 'error' or 'info'.
 */
function showMessage(message, type = 'info') {
    // logger.log(`Message (${type}): ${message}`);

    // Remove existing toast if present
    const existing = document.querySelector('#toast-notification');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.className = `toast-notification toast-${type}`;
    // Announce to assistive tech: errors assertively, everything else politely.
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    document.body.append(toast);

    // Trigger show animation
    requestAnimationFrame(() => toast.classList.add('show'));

    // Auto-dismiss after 4 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            if (toast.parentNode) toast.remove();
        }, 300);
    }, 4000);
}

/**
 * Letter label for an answer option (A, B, C …), shown on the host's screen
 * and the players' buttons so the class can talk about "B".
 * @param {number} index
 * @returns {string}
 */
function optionLetter(index) {
    return String.fromCodePoint(65 + index);
}

// --- Scoring and ranking (pure) ---

/**
 * Share of a question's points for a multiple-choice answer: the overlap of
 * chosen and correct options, |correct ∩ chosen| / |correct ∪ chosen| — the
 * score the study app gives. One right plus one wrong option of a
 * single-answer question earns half, so ticking extra options never pays off
 * on average (the old "right share minus wrong share" paid two thirds).
 * @param {number[]} correctIndices
 * @param {number[]} chosenIndices
 * @returns {number} 0..1
 */
function mcScoreRatio(correctIndices, chosenIndices) {
    const correct = new Set(correctIndices);
    const chosen = new Set(chosenIndices);
    let hits = 0;
    for (const i of chosen) if (correct.has(i)) hits++;
    const union = correct.size + chosen.size - hits;
    return union === 0 ? 0 : hits / union;
}

/**
 * A flat pair list [term, assignment, term, assignment, …] (how a matching
 * answer travels) as a set of "term:assignment" keys; repeats collapse.
 * @param {unknown} flat
 * @returns {Set<string>}
 */
function pairKeys(flat) {
    const keys = new Set();
    if (!Array.isArray(flat)) return keys;
    for (let i = 0; i + 1 < flat.length; i += 2) keys.add(`${flat[i]}:${flat[i + 1]}`);
    return keys;
}

/**
 * Share of a question's points for a matching answer: correct pairs out of
 * the pairs the card needs — or out of the pairs made, when there are more,
 * so linking a term to every assignment can't collect the points.
 * @param {number[]} correctFlat - the card's pairs, flat
 * @param {number[]} answerFlat - the player's pairs, flat
 * @returns {number} 0..1
 */
function matchingScoreRatio(correctFlat, answerFlat) {
    const correct = pairKeys(correctFlat);
    const made = pairKeys(answerFlat);
    if (correct.size === 0) return 0;
    let hits = 0;
    for (const key of made) if (correct.has(key)) hits++;
    return hits / Math.max(correct.size, made.size);
}

/**
 * Places for a score-sorted ranking, shared on a tie (1, 1, 3): equal
 * displayed — i.e. rounded — points mean an equal place, as in the poll.
 * @param {number[]} sortedScores - highest first
 * @returns {number[]} 1-based place per entry
 */
function competitionRanks(sortedScores) {
    const ranks = [];
    for (const [i, score] of sortedScores.entries()) {
        const tied = i > 0 && Math.round(score) === Math.round(sortedScores[i - 1]);
        ranks.push(tied ? ranks[i - 1] : i + 1);
    }
    return ranks;
}

// --- Matching cards in a live round ---

/**
 * The matching layout of a question frame, or null for multiple choice (or a
 * layout that doesn't fit the options).
 * @param {{options?: unknown[], matching?: unknown}} qData
 * @returns {{left: number, pairs: number, reuseLeft: boolean, reuseRight: boolean}|null}
 */
function matchingLayoutOf(qData) {
    const m = qData && qData.matching;
    const count = Array.isArray(qData?.options) ? qData.options.length : 0;
    if (!m || typeof m !== 'object') return null;
    if (!Number.isInteger(m.left) || m.left < 1 || m.left >= count) return null;
    if (!Number.isInteger(m.pairs) || m.pairs < 1) return null;
    return {
        left: m.left,
        pairs: m.pairs,
        reuseLeft: m.reuseLeft === true,
        reuseRight: m.reuseRight === true,
    };
}

/**
 * What a player has to know beyond "pair them": which tiles fit more than
 * once. Empty for most questions.
 * @param {{reuseLeft: boolean, reuseRight: boolean}} layout
 * @returns {string}
 */
function matchingReuseNote(layout) {
    if (layout.reuseLeft && layout.reuseRight) return 'Links und rechts passt manches mehrmals.';
    if (layout.reuseLeft) return 'Links passt manches mehrmals.';
    return layout.reuseRight ? 'Rechts passt manches mehrmals.' : '';
}

/** The relay passes an answer of at most 20 numbers: 10 pairs. */
const MAX_LIVE_MATCHING_PAIRS = 10;

/**
 * Whether a deck card is a matching card that can be played live: two or more
 * pairs ({left, right}; a distractor has no left), at least one real pair, and
 * no more pairs than an answer can carry.
 * @param {object} q
 * @returns {boolean}
 */
function isValidMatchingQuestion(q) {
    if (!q || typeof q.question !== 'string' || !q.question.trim()) return false;
    if (!Array.isArray(q.pairs) || q.pairs.length < 2) return false;
    const wellFormed = q.pairs.every(
        (p) =>
            p &&
            typeof p.right === 'string' &&
            p.right.trim() !== '' &&
            (p.left === null || p.left === undefined || typeof p.left === 'string')
    );
    if (!wellFormed) return false;
    const real = new Set(
        q.pairs.filter((p) => typeof p.left === 'string').map((p) => `${p.left}\u0000${p.right}`)
    );
    return real.size > 0 && real.size <= MAX_LIVE_MATCHING_PAIRS;
}

/**
 * Lay a matching card out for a live round: its distinct terms (left, in the
 * card's order) and assignments (right, shuffled; a distractor has no term)
 * as one option list, terms first. Pairs are index pairs into that list.
 * @param {{pairs: Array<{left?: string|null, right: string}>}} card
 * @returns {{options: string[], correct: number[], layout: {left: number, pairs: number, reuseLeft: boolean, reuseRight: boolean}}}
 */
function layoutMatching(card) {
    const lefts = [...new Set(card.pairs.map((p) => p.left).filter((l) => typeof l === 'string'))];
    const rights = [...new Set(card.pairs.map((p) => p.right))];
    shuffleArray(rights);
    const correctKeys = new Set();
    const correct = [];
    const leftUse = new Map();
    const rightUse = new Map();
    for (const p of card.pairs) {
        if (typeof p.left !== 'string') continue;
        const pair = [lefts.indexOf(p.left), lefts.length + rights.indexOf(p.right)];
        if (correctKeys.has(pair.join(':'))) continue;
        correctKeys.add(pair.join(':'));
        correct.push(...pair);
        leftUse.set(p.left, (leftUse.get(p.left) || 0) + 1);
        rightUse.set(p.right, (rightUse.get(p.right) || 0) + 1);
    }
    return {
        options: [...lefts, ...rights],
        correct,
        layout: {
            left: lefts.length,
            pairs: correct.length / 2,
            // Whether a term / an assignment takes more than one partner: the
            // phone then keeps that column's tiles after pairing.
            reuseLeft: [...leftUse.values()].some((n) => n > 1),
            reuseRight: [...rightUse.values()].some((n) => n > 1),
        },
    };
}

/**
 * Long statements get the wider column, for pairs and loose tiles alike.
 * @param {HTMLElement} el
 * @param {string[]} lefts
 * @param {string[]} rights
 */
function setMatchingColumns(el, lefts, rights) {
    const left = Math.max(0, ...lefts.map((t) => t.length));
    const right = Math.max(0, ...rights.map((t) => t.length));
    el.classList.toggle('long-right', right > 24 && right > left * 1.5);
    el.classList.toggle('long-left', left > 24 && left > right * 1.5);
}

/**
 * The texts a question shows: its options, or a matching card's terms and
 * assignments.
 * @param {object} q
 * @returns {string[]}
 */
function questionItems(q) {
    if (Array.isArray(q.pairs)) {
        const lefts = q.pairs.map((p) => p.left).filter((l) => typeof l === 'string');
        return [...new Set(lefts), ...new Set(q.pairs.map((p) => p.right))];
    }
    return q.options;
}

/**
 * Shows a specific view and hides all other views.
 * @param {string} viewToShowId - The ID of the view element to show.
 */
function showView(viewToShowId) {
    for (const view of document.querySelectorAll('.view')) view.classList.remove('active');
    const viewElement = document.querySelector(`#${CSS.escape(viewToShowId)}`);
    if (viewElement) viewElement.classList.add('active');
    else console.error('View not found:', viewToShowId);

    // Hide role selection buttons once a role is chosen, and bring them back
    // on the way out (a player's "Nochmal spielen", a terminated quiz) —
    // otherwise the page is left blank.
    if (viewToShowId === 'host-view' || viewToShowId === 'player-view') {
        document.querySelector('#role-selection').classList.add('hidden');
    } else if (viewToShowId === 'role-selection') {
        document.querySelector('#role-selection').classList.remove('hidden');
    }

    // The privacy-notice link is only relevant on the landing screen. Once a
    // game is underway, hide it so players/hosts can't accidentally tap it and
    // navigate away from their live session.
    document
        .querySelector('#privacy-footer')
        ?.classList.toggle('hidden', viewToShowId !== 'role-selection');
}

// --- Lobby cosmetics ---
// Curated avatar set: RGI ZWJ professions on the gender-neutral 🧑 base, plus
// single-codepoint fantasy/activity emojis. Player names stay separate; the
// avatar prefixes the name. Old emoji fonts will fall back to side-by-side
// glyphs for the ZWJ entries — accepted as a known limitation.
const LOBBY_ZWJ = '‍';
const LOBBY_AVATAR_BASES = [
    { id: 'woman', emoji: '👩', label: 'Frau' },
    { id: 'person', emoji: '🧑', label: 'Person' },
    { id: 'man', emoji: '👨', label: 'Mann' },
];
const LOBBY_AVATAR_BASE_DEFAULT = 'person';
// Every accessory below is an RGI ZWJ partner for all three bases above.
const LOBBY_AVATAR_ACCESSORIES = [
    { id: 'rocket', emoji: '🚀', label: 'Astronaut*in' },
    { id: 'firetruck', emoji: '🚒', label: 'Feuerwehr' },
    { id: 'plane', emoji: '✈️', label: 'Pilot*in' },
    { id: 'microscope', emoji: '🔬', label: 'Forscher*in' },
    { id: 'palette', emoji: '🎨', label: 'Kunst' },
    { id: 'mic', emoji: '🎤', label: 'Gesang' },
    { id: 'cooking', emoji: '🍳', label: 'Kochen' },
    { id: 'medical', emoji: '⚕️', label: 'Medizin' },
    { id: 'justice', emoji: '⚖️', label: 'Justiz' },
    { id: 'farm', emoji: '🌾', label: 'Landwirtschaft' },
    { id: 'wrench', emoji: '🔧', label: 'Mechanik' },
    { id: 'computer', emoji: '💻', label: 'Computer' },
    { id: 'factory', emoji: '🏭', label: 'Fabrik' },
    { id: 'office', emoji: '💼', label: 'Büro' },
    { id: 'baby', emoji: '🍼', label: 'Pflege' },
];
const LOBBY_AVATAR_BASE_SET = new Set(LOBBY_AVATAR_BASES.map((b) => b.id));
const LOBBY_AVATAR_ACCESSORY_SET = new Set(LOBBY_AVATAR_ACCESSORIES.map((a) => a.id));
const LOBBY_AVATAR_STORAGE_KEY = 'quiz_lobby_avatar_v2';

/**
 * Composes the avatar string from a base id + optional accessory id. Returns
 * the bare base emoji when no accessory is selected.
 * @param {string} baseId
 * @param {string|null} accessoryId
 * @returns {string}
 */
function composeAvatar(baseId, accessoryId) {
    const base = LOBBY_AVATAR_BASES.find((b) => b.id === baseId);
    if (!base) return '';
    if (!accessoryId) return base.emoji;
    const acc = LOBBY_AVATAR_ACCESSORIES.find((a) => a.id === accessoryId);
    if (!acc) return base.emoji;
    return base.emoji + LOBBY_ZWJ + acc.emoji;
}

/**
 * Parses an avatar string back into base/accessory ids so a server-sent
 * avatar (e.g. on reconnect) can rehydrate the picker state.
 * @param {string} str
 * @returns {{base: string, accessory: (string|null)} | null}
 */
function parseAvatarString(str) {
    if (typeof str !== 'string' || !str) return null;
    const parts = str.split(LOBBY_ZWJ);
    const base = LOBBY_AVATAR_BASES.find((b) => b.emoji === parts[0]);
    if (!base) return null;
    if (parts.length === 1) return { base: base.id, accessory: null };
    if (parts.length === 2) {
        const acc = LOBBY_AVATAR_ACCESSORIES.find((a) => a.emoji === parts[1]);
        if (acc) return { base: base.id, accessory: acc.id };
    }
    return null;
}

/**
 * Recomposes the avatar from the current base/accessory, persists it to
 * localStorage, and notifies the server. Module-level so the picker
 * functions can stay light.
 */
function commitAvatar() {
    playerAvatar = composeAvatar(playerAvatarBase, playerAvatarAccessory);
    try {
        localStorage.setItem(
            LOBBY_AVATAR_STORAGE_KEY,
            JSON.stringify({ base: playerAvatarBase, accessory: playerAvatarAccessory })
        );
    } catch {
        /* private mode */
    }
    if (playerWs && playerWs.readyState === WebSocket.OPEN) {
        playerWs.send(JSON.stringify({ type: 'update_avatar', avatar: playerAvatar }));
    }
}

// Host "censor" names in the style of Kahoot / Ubuntu codenames: an
// alliterative adjective + animal ("Brave Badger", "Jolly Jaguar"). Only
// friendly adjectives, and no animals a class could turn into a jab (hippo,
// walrus, sloth …) — the name replaces one the teacher just removed. Every
// adjective's initial has at least one animal.
const RANDOM_NAME_ADJECTIVES = [
    'Agile',
    'Amazing',
    'Brave',
    'Bouncy',
    'Calm',
    'Clever',
    'Cosmic',
    'Daring',
    'Dapper',
    'Eager',
    'Epic',
    'Fearless',
    'Friendly',
    'Gentle',
    'Groovy',
    'Happy',
    'Jazzy',
    'Jolly',
    'Keen',
    'Kind',
    'Lively',
    'Lucky',
    'Magic',
    'Mighty',
    'Nimble',
    'Noble',
    'Playful',
    'Plucky',
    'Quick',
    'Radiant',
    'Rapid',
    'Snappy',
    'Sunny',
    'Swift',
    'Terrific',
    'Trusty',
    'Wise',
    'Witty',
    'Zesty',
    'Zippy',
];
const RANDOM_NAME_ANIMALS = [
    'Alpaca',
    'Armadillo',
    'Badger',
    'Beaver',
    'Bison',
    'Capybara',
    'Cheetah',
    'Coyote',
    'Dingo',
    'Dolphin',
    'Eagle',
    'Emu',
    'Falcon',
    'Flamingo',
    'Fox',
    'Gecko',
    'Giraffe',
    'Gorilla',
    'Hedgehog',
    'Heron',
    'Jaguar',
    'Jellyfish',
    'Kangaroo',
    'Kiwi',
    'Koala',
    'Lemur',
    'Llama',
    'Lynx',
    'Meerkat',
    'Moose',
    'Narwhal',
    'Newt',
    'Panda',
    'Penguin',
    'Puffin',
    'Quail',
    'Quokka',
    'Raccoon',
    'Reindeer',
    'Seal',
    'Squirrel',
    'Tiger',
    'Toucan',
    'Turtle',
    'Wolf',
    'Wombat',
    'Zebra',
];

/**
 * @template T
 * @param {T[]} arr
 * @returns {T}
 */
function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

/** @returns {string} e.g. "Brave Badger" */
function makeRandomPlayerName() {
    const adjective = pickRandom(RANDOM_NAME_ADJECTIVES);
    const animal = pickRandom(RANDOM_NAME_ANIMALS.filter((a) => a[0] === adjective[0]));
    return `${adjective} ${animal}`;
}

/**
 * A random, friendly player name that is not in `taken`.
 * @param {Set<string>} taken - names already used in the room
 * @returns {string}
 */
function generateRandomPlayerName(taken) {
    for (let i = 0; i < 50; i++) {
        const name = makeRandomPlayerName();
        if (!taken.has(name)) return name;
    }
    let n = 2;
    const base = makeRandomPlayerName();
    while (taken.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
}

// Themes mirror audio/themes/<id>/ folders. Keep ids in sync with the server.
// Set `voteDisabled: true` on a theme while its clips are still missing:
// players then cannot vote for it (the button renders disabled) and its
// audio is not prefetched.
const LOBBY_MUSIC_THEMES = [
    { id: 'arcade', label: 'Arcade', icon: '🕹️', tagline: 'Schnell & spielerisch' },
    { id: 'cinematic', label: 'Cinematic', icon: '🎬', tagline: 'Episch & dramatisch' },
    { id: 'modern_minimal', label: 'Minimal', icon: '📱', tagline: 'Klar & ruhig' },
    { id: 'classical', label: 'Klassik', icon: '🎻', tagline: 'Elegant & akademisch' },
    { id: 'lofi', label: 'LoFi', icon: '🎧', tagline: 'Chillig & gemütlich' },
];
const LOBBY_HOST_MUSIC_DEFAULT = 'modern_minimal';
const LOBBY_HOST_MUSIC_STORAGE_KEY = 'quiz_host_lobby_music';
const LOBBY_MUSIC_THEME_LABELS = {
    arcade: 'Arcade',
    cinematic: 'Cinematic',
    modern_minimal: 'Minimal',
    classical: 'Klassik',
    lofi: 'LoFi',
    none: 'Keine Musik',
};
const LOBBY_MUSIC_VOTE_OPTIONS = [
    ...LOBBY_MUSIC_THEMES,
    { id: 'none', label: 'Keine Musik', icon: '🔇', tagline: 'Stille fürs Lernen' },
];
const LOBBY_MUSIC_VOTE_IDS = new Set(LOBBY_MUSIC_VOTE_OPTIONS.map((o) => o.id));
const LOBBY_MUSIC_VOTE_DISABLED = new Set(
    LOBBY_MUSIC_THEMES.filter((t) => t.voteDisabled).map((t) => t.id)
);

// Host-side audio split into seamless loops vs. one-shot stingers.
// See audio/themes/README.md for the full spec.
const HOST_AUDIO_LOOPS = new Set(['lobby', 'question', 'leaderboard']);
const HOST_AUDIO_STINGERS = new Set(['time_up', 'new_question']);
// Loops that pick up where they stopped when they come back: each scoreboard
// plays the next part of the leaderboard song instead of its opening again.
// The question loop restarts, since it builds tension from its start.
const HOST_AUDIO_RESUME = new Set(['leaderboard']);
// Universal one-shot played on the final results screen — same file for all
// themes (and even when the chosen theme is "none").
const HOST_AUDIO_FINAL_PATH = 'audio/final.opus';

// Scoring: every Nth question is a "double points" round (2× the progressive
// base + speed score). The finale is always a double-points round too — see
// isDoublePointsRound().
const DOUBLE_POINTS_EVERY = 5;
const DOUBLE_POINTS_MULTIPLIER = 2;

/**
 * Builds the audio file URL for a (theme, track) pair.
 * @param {string} theme
 * @param {string} track
 * @returns {string}
 */
function audioFilePath(theme, track) {
    return `audio/themes/${theme}/${track}.opus`;
}

/**
 * Generates a random alphanumeric ID of a specified length.
 * @param {number} length - The desired length of the ID.
 * @returns {string} The generated alphanumeric ID.
 */
function generateAlphanumericId(length) {
    // Excludes 0/O and 1/I to avoid confusion when read aloud or copied.
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

/**
 * Shuffles an array in place using the Fisher-Yates (Knuth) algorithm.
 * @param {Array} array - The array to shuffle.
 */
function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

// --- App initialization ---
// QR Code Modal elements (declared globally for early access)
let qrModalOverlay = null;
let qrModalCloseBtn = null;
let largeQrcodeContainer = null;
let modalRoomIdSpan = null;

document.addEventListener('DOMContentLoaded', () => {
    // Verify WebSocket URL is configured
    if (!WS_URL || !WS_URL.startsWith('ws')) {
        console.error('WebSocket server URL not configured or invalid:', WS_URL);
        showMessage('Server-URL nicht konfiguriert. Bitte überprüfe die Konfiguration.', 'error');
        return;
    }

    // Initialize QR modal elements as soon as DOM is ready
    qrModalOverlay = document.querySelector('#qr-modal-overlay');
    qrModalCloseBtn = document.querySelector('#qr-modal-close');
    largeQrcodeContainer = document.querySelector('#large-qrcode');
    modalRoomIdSpan = document.querySelector('#modal-room-id');

    // Event listener for closing the QR code modal when clicking the close button
    if (qrModalCloseBtn) {
        qrModalCloseBtn.addEventListener('click', () => {
            if (qrModalOverlay) {
                qrModalOverlay.classList.add('hidden');
            }
        });
    }

    // Event listener for closing the QR code modal when clicking the overlay itself
    if (qrModalOverlay) {
        qrModalOverlay.addEventListener('click', (event) => {
            // Only close if the click target is the overlay itself, not its children
            if (event.target === qrModalOverlay) {
                qrModalOverlay.classList.add('hidden');
            }
        });
    }
    document.addEventListener('keydown', (event) => {
        if (
            event.key === 'Escape' &&
            qrModalOverlay &&
            !qrModalOverlay.classList.contains('hidden')
        ) {
            qrModalOverlay.classList.add('hidden');
            document.querySelector('#qrcode')?.focus();
        }
    });

    // Event listener for "Host a Quiz" button
    document.querySelector('#host-btn').addEventListener('click', () => {
        showView('host-view');
        initializeHostFeatures();
    });
    // Event listener for "Join a Quiz" button
    document.querySelector('#player-btn').addEventListener('click', () => {
        showView('player-view');
        initializePlayerFeatures();
    });

    const reconnectHostBtn = document.querySelector('#reconnect-host-btn');
    const reconnectPlayerBtn = document.querySelector('#reconnect-player-btn');
    reconnectHostBtn.classList.add('hidden');
    reconnectPlayerBtn.classList.add('hidden');

    reconnectHostBtn.addEventListener('click', () => {
        const session = getActiveSession();
        if (!session || session.role !== 'host') {
            showMessage('Keine aktive Host-Sitzung gefunden.', 'error');
            reconnectHostBtn.classList.add('hidden');
            return;
        }
        showView('host-view');
        initializeHostFeatures({ roomId: session.roomId, sessionId: session.sessionId });
    });

    reconnectPlayerBtn.addEventListener('click', () => {
        reconnectPlayerBtn.classList.remove('pulse-cta');
        const session = getActiveSession();
        if (!session || session.role !== 'player') {
            showMessage('Keine aktive Spieler-Sitzung gefunden.', 'error');
            reconnectPlayerBtn.classList.add('hidden');
            return;
        }
        showView('player-view');
        initializePlayerFeatures({
            roomId: session.roomId,
            sessionId: session.sessionId,
            playerName: session.playerName,
        });
    });

    // Determine initial view. Priority order:
    //   0. Reload from "Neues Quiz hosten" → straight to the host setup.
    //   1. ?host=ROOMCODE URL param that points at a *different* room than
    //      the saved session → respect the URL, treat as a fresh join. A
    //      shared invite link is an explicit "join this room" intent that
    //      auto-reconnecting to the old room would silently override.
    //   2. Saved player session → auto-reconnect silently. Players reload
    //      mid-game and just need to be back where they were.
    //   3. Saved host session → land on role-selection with the reconnect
    //      button highlighted. The host has to make an explicit choice
    //      between resuming and starting fresh (closing the old game), so
    //      we don't auto-reconnect them — that would lock them out of the
    //      "host a new quiz" path on every reload.
    //   4. ?host=ROOMCODE URL param (no conflicting session) → player view
    //      with code pre-filled.
    //   5. Fallback → role-selection.
    const urlParams = new URLSearchParams(globalThis.location.search);
    const hostIdFromUrl = (urlParams.get('host') || '').toUpperCase();
    const savedSession = getActiveSession();
    const savedRoomId = savedSession ? (savedSession.roomId || '').toUpperCase() : '';
    const urlOverridesSession =
        hostIdFromUrl &&
        savedSession &&
        savedSession.role === 'player' &&
        hostIdFromUrl !== savedRoomId;
    let restartAsHost = false;
    try {
        restartAsHost = sessionStorage.getItem(HOST_RESTART_KEY) === '1';
        sessionStorage.removeItem(HOST_RESTART_KEY);
    } catch {
        /* private mode */
    }

    if (restartAsHost) {
        showView('host-view');
        initializeHostFeatures();
    } else if (urlOverridesSession) {
        // Drop the stale player session so the host_reconnected-style
        // auto-reconnect logic in initPlayerConnection doesn't pick it up
        // by per-room key, and so the user can pick a fresh name.
        clearActiveSession();
        showView('player-view');
        initializePlayerFeatures();
        document.querySelector('#room-code-input').value = hostIdFromUrl;
        document.querySelector('#player-name-input').focus();
    } else if (savedSession && savedSession.role === 'player') {
        showView('player-view');
        initializePlayerFeatures({
            roomId: savedSession.roomId,
            sessionId: savedSession.sessionId,
            playerName: savedSession.playerName,
        });
    } else if (savedSession && savedSession.role === 'host') {
        showView('role-selection');
        reconnectHostBtn.classList.remove('hidden');
        reconnectHostBtn.classList.add('pulse-cta');
    } else if (hostIdFromUrl) {
        // URL param: navigate directly to player view and pre-fill room code;
        // the name is all that's left to type.
        showView('player-view');
        initializePlayerFeatures();
        document.querySelector('#room-code-input').value = hostIdFromUrl;
        document.querySelector('#player-name-input').focus();
    } else {
        showView('role-selection');
    }

    // Reconnect WebSocket when tab becomes visible again. Also fire an
    // immediate keepalive on any still-open socket: setInterval-based timers
    // are throttled in backgrounded tabs (commonly clamped to 1/min), so a
    // proxy idle timeout could bite right around the foregrounding moment.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // logger.log('Tab became visible, checking connections...');

        pingNow(hostWs);
        pingNow(playerWs);
        if (hostWs && hostWs.readyState !== WebSocket.OPEN && hostRoomId) {
            reconnectHostWs();
        }
        if (playerWs && playerWs.readyState !== WebSocket.OPEN && playerRoomId) {
            reconnectPlayerWs();
        }
    });

    // Mobile networks frequently drop WebSockets without the browser noticing;
    // the close event can take a full heartbeat cycle (or more) to fire. When
    // the OS reports the network coming back, kick off a reconnect immediately
    // instead of waiting for the next backoff tick. The in-flight guards make
    // this safe to call even if a reconnect is already running.
    globalThis.addEventListener('online', () => {
        if (
            hostRoomId &&
            !hostSuppressReconnect &&
            !hostReconnecting &&
            (!hostWs || hostWs.readyState !== WebSocket.OPEN) &&
            typeof reconnectHostWs === 'function'
        ) {
            hostWsReconnectAttempts = 0;
            reconnectHostWs();
        }
        if (
            playerRoomId &&
            !playerSuppressReconnect &&
            !playerReconnecting &&
            (!playerWs || playerWs.readyState !== WebSocket.OPEN) &&
            typeof reconnectPlayerWs === 'function'
        ) {
            // Fresh attempt budget on network restoration — symmetric with
            // the host branch above.
            playerWsReconnectAttempts = 0;
            reconnectPlayerWs();
        }
    });
});

// --- Host State & Initialization Flag ---
// reconnectHostWs is defined inside initializeHostFeatures (it closes over
// the locally-scoped handleHostMessage), but the visibilitychange handler
// in DOMContentLoaded needs to call it from the outer scope. We expose it
// via this module-level binding, assigned when initializeHostFeatures runs.
let reconnectHostWs = null;
let hostGlobalQuizState = null;
let hostWs = null;
let hostSessionId = null;
let isHostInitialized = false;
let hostTimerInterval = null;
// Deferred endQuestion() fired by startTimer when the bar reaches 0. Tracked
// at module scope so endQuestion (or a follow-up startTimer) can cancel it —
// otherwise a pending fire from the previous round could close out the next
// question if the host clicks "Next" inside the 2s grace window.
let hostEndQuestionTimeout = null;
// Grace timer for mid-question disconnects. When a player_left arrives while
// a question is active and that disconnect makes every *remaining* connected
// player look "all answered", we defer endQuestion for DISCONNECT_GRACE_MS so
// a page-reloading player can rejoin and submit. Cleared if any player
// reconnects, if a new submission lands, or when the round advances.
let hostDisconnectGraceTimeout = null;
const DISCONNECT_GRACE_MS = 10_000;
let hostQuestionStartTime = null;
let hostRoomId = null;
let hostBeforeUnloadHandler = null;
let hostWsReconnectAttempts = 0;
let hostPendingQuestion = null;
// Results computed while the host socket was down; flushed after reconnect so
// players don't sit on the question screen until the next round.
let hostPendingResults = null;
let hostSuppressReconnect = false;
// True while a reconnect attempt is in flight (awaiting connectWithRetry).
// Prevents close, visibilitychange, `online`, and a manual button click from
// racing into multiple parallel WebSocket connections.
let hostReconnecting = false;
let hostHeartbeat = null;
const HOST_MAX_RECONNECT_ATTEMPTS = 30;
// Player reconnect attempt counter — module scope so the `online` event
// listener can reset it after a long outage. Was previously closure-local
// to initPlayerConnection, which meant a maxed-out counter could not be
// rescued by a network-restored signal.
let playerWsReconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 30;
// After a server restart the room only exists again once the host has
// restored it; a reconnecting player keeps retrying the join meanwhile.
const ROOM_WAIT_RETRY_MS = 3000;
const ROOM_WAIT_MAX_RETRIES = 20;

/**
 * Minimal host-side audio engine. One looping `<audio>` element re-pointed at
 * the chosen theme's track files. Empty/missing files fail silently — the
 * placeholder `.opus` files in audio/themes are intentionally empty until the
 * host records over them.
 * @param v
 * @returns {{setTheme:Function, play:Function, stop:Function, getTheme:Function}}
 */
function clamp01(v) {
    return Math.max(0, Math.min(1, v));
}

const CLASS_GOAL_KEY = 'quiz_class_goal';

/**
 * The goal the class aims for together, as the teacher left it last time.
 * @returns {{percent: number, shown: boolean}}
 */
function loadClassGoal() {
    const goal = { percent: 75, shown: true };
    try {
        const saved = JSON.parse(localStorage.getItem(CLASS_GOAL_KEY) || 'null');
        if (saved && Number.isInteger(saved.percent)) {
            goal.percent = Math.min(100, Math.max(10, saved.percent));
            goal.shown = saved.shown !== false;
        }
    } catch {
        /* private mode or a broken entry: the default */
    }
    return goal;
}

/**
 * @param {{percent: number, shown: boolean}} goal
 */
function saveClassGoal(goal) {
    try {
        localStorage.setItem(CLASS_GOAL_KEY, JSON.stringify(goal));
    } catch {
        /* private mode */
    }
}

/**
 * The class result, above every ranking: how much everyone got right
 * together, and the goal.
 * @param {HTMLElement} el
 * @param {number} percent
 * @param {number|null} goal - null: the teacher plays without one
 */
function fillClassResult(el, percent, goal) {
    const reached = goal !== null && percent >= goal;
    el.classList.toggle('reached', reached);
    const bar = make('div', 'class-bar');
    const fill = document.createElement('i');
    fill.style.setProperty('--share', String(percent));
    bar.append(fill);
    el.replaceChildren(
        make('h2', '', 'Gemeinsam richtig'),
        make('strong', '', `${percent} %`),
        bar
    );
    if (goal === null) return;
    const mark = document.createElement('b');
    mark.style.setProperty('--goal', String(goal));
    bar.append(mark);
    el.append(make('p', '', reached ? 'Klassenziel geschafft!' : `Klassenziel ${goal} %`));
}

// --- Phase veil + fly-in helpers ---
// One persistent #phase-veil overlay in the document; we just toggle the
// `up` class to fade it in/out and set data-theme for the per-theme tint.
let phaseVeilEl = null;
function getPhaseVeil() {
    if (!phaseVeilEl) phaseVeilEl = document.querySelector('#phase-veil');
    return phaseVeilEl;
}

function raisePhaseVeil() {
    getPhaseVeil()?.classList.add('up');
}

function lowerPhaseVeil() {
    const el = getPhaseVeil();
    if (el) el.classList.remove('up');
}

/**
 * Fill the topic screen before a question. It is the only place that tells
 * the number of the question, its topic, how it is answered and whether it
 * counts double; the question screen itself shows only what is needed to
 * answer.
 * @param {object} round
 * @param {number} round.index - 0-based
 * @param {number} round.total
 * @param {unknown} round.categories
 * @param {boolean} round.matching
 * @param {(index: number) => boolean} round.isDouble
 */
function fillTopicScreen({ index, total, categories, matching, isDouble }) {
    const topic = (Array.isArray(categories) ? categories : [])
        .filter((c) => typeof c === 'string' && c.trim())
        .map((c) => c.trim())
        .join(', ');
    const position = `Frage ${index + 1} von ${total}`;
    document.querySelector('#veil-position').textContent = topic ? position : '';
    const topicEl = document.querySelector('#veil-topic');
    topicEl.textContent = topic || position;
    topicEl.dataset.length = lengthClass(topicEl.textContent);

    const { typeIcon } = globalThis.symbols;
    document
        .querySelector('#veil-type')
        .replaceChildren(
            typeIcon(matching ? 'match' : 'mc', 76),
            textSpan(matching ? 'Paare zuordnen' : 'Eine oder mehrere Antworten')
        );
    document.querySelector('#veil-double').classList.toggle('hidden', !isDouble(index));

    const path = document.querySelector('#veil-path');
    path.toggleAttribute('data-dense', total > 24);
    path.replaceChildren(
        ...Array.from({ length: total }, (_, i) => {
            const step = make('i', '', isDouble(i) ? '2×' : '');
            step.classList.toggle('double', isDouble(i));
            step.classList.toggle('done', i < index);
            step.classList.toggle('now', i === index);
            return step;
        })
    );
}

/**
 * @param {string} topic
 * @returns {'short'|'medium'|'long'} which type size the topic screen takes
 */
function lengthClass(topic) {
    if (topic.length < 16) return 'short';
    return topic.length < 40 ? 'medium' : 'long';
}

/** Type sizes tried on the board, from full (1) to the smallest allowed (0). */
const FIT_STEPS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0];

/**
 * Make a question fit the board: the largest type at which nothing is cut
 * off (quiz.css uses --k). Words break only if one is still too wide at half
 * size.
 * An upright screen scrolls instead.
 * @param {HTMLElement} stage
 */
function fitStage(stage) {
    if (globalThis.matchMedia?.('(max-aspect-ratio: 1/1)').matches) {
        stage.style.setProperty('--k', '0.6');
        return;
    }
    const texts = [...stage.querySelectorAll('h1, .option-text, .host-match-item')];
    const tooWide = () => texts.some((el) => el.scrollWidth > el.clientWidth + 1);
    stage.classList.add('whole-words');
    for (const k of FIT_STEPS) {
        stage.style.setProperty('--k', String(k));
        if (k <= 0.5 && tooWide()) stage.classList.remove('whole-words');
        if (stage.scrollHeight <= stage.clientHeight + 1 && !tooWide()) return;
    }
}

/**
 * Restart an entrance animation on `el`. Default class is `phase-fly-up`;
 * pass `phase-burst-up` for the bigger leaderboard reveal. Removing then
 * re-adding the class on the same frame is a no-op, so we wait one frame
 * between toggles.
 * @param {HTMLElement} el
 * @param {string} [className]
 */
function flyInElement(el, className = 'phase-fly-up') {
    if (!el) return;
    el.classList.remove(className);
    requestAnimationFrame(() => el.classList.add(className));
}

/**
 * Unveil one staged podium element (a pedestal or the rest-of-field list).
 * @param {HTMLElement|null|undefined} el
 */
function revealPodiumElement(el) {
    if (el) el.classList.remove('podium-pending');
}

/**
 * Show a question's code snippet (the optional `code` field of a deck card) in
 * its <pre>, or hide the <pre> when the question has none. With a language
 * highlight.js knows (`codeLanguage`, e.g. "python", "csharp") the code is
 * highlighted and labelled; highlight.js escapes the source and only adds
 * <span class="hljs-…">. Otherwise textContent keeps it inert.
 * @param {HTMLElement|null} el
 * @param {unknown} code
 * @param {unknown} [language]
 */
function renderQuestionCode(el, code, language) {
    if (!el) return;
    const text = typeof code === 'string' ? code.trimEnd() : '';
    const lang = typeof language === 'string' ? language.trim().toLowerCase() : '';
    const definition = text && lang ? globalThis.hljs?.getLanguage(lang) : null;
    let html = null;
    if (definition) {
        try {
            html = globalThis.hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
        } catch {
            html = null;
        }
    }
    if (html === null) {
        el.textContent = text;
        delete el.dataset.language;
    } else {
        el.innerHTML = html;
        el.dataset.language = definition.name || lang;
    }
    el.classList.toggle('hidden', !text);
}

const preloadedAudioThemes = new Set();

/**
 * Warm the HTTP cache with the audio files of the given themes, so the first
 * time a stinger is set as `audio.src` the browser already has the bytes
 * locally. Without this, the very first `new_question.opus` (or any other
 * stinger) would incur a download round-trip and miss its cue. Each theme is
 * fetched once; themes nobody can pick are never requested (no 404 noise).
 * @param {string[]} themes
 */
function preloadAudioCache(themes) {
    const tracks = [...HOST_AUDIO_LOOPS, ...HOST_AUDIO_STINGERS];
    const urls = [];
    if (!preloadedAudioThemes.has('__final__')) {
        preloadedAudioThemes.add('__final__');
        urls.push(HOST_AUDIO_FINAL_PATH);
    }
    for (const theme of themes) {
        if (theme === 'none' || preloadedAudioThemes.has(theme)) continue;
        preloadedAudioThemes.add(theme);
        for (const track of tracks) urls.push(audioFilePath(theme, track));
    }
    for (const url of urls) {
        // Same-origin → no CORS. `force-cache` serves from cache if already
        // present, otherwise the request still populates it for later loads.
        fetch(url, { cache: 'force-cache' }).catch(() => {
            /* ignore */
        });
    }
}

function createMusicEngine() {
    // Prefetch on engine creation so by the time the host clicks
    // "Quiz hosten" → "Fragen starten", every votable theme is cached. Other
    // themes load when the host picks them for the lobby (setTheme).
    preloadAudioCache(
        LOBBY_MUSIC_THEMES.map((t) => t.id).filter((id) => !LOBBY_MUSIC_VOTE_DISABLED.has(id))
    );

    // Crossfade tunables. 250 ms per the user's preference; the same
    // machinery handles both track transitions (lobby → question) and
    // same-track loop wraps (lobby's last 250 ms overlaps its restart).
    const FADE_MS = 250;
    const FADE_TICK_MS = 20;
    const LOOP_VOLUME = 0.7;
    const STINGER_VOLUME = 0.85;

    function makeLoopAudio() {
        const a = new Audio();
        a.loop = false; // manual loop management with crossfade
        a.preload = 'auto';
        a.volume = 0;
        a.addEventListener('error', () => {
            /* silent fallback */
        });
        return a;
    }

    // Ping-pong pair of loop elements: while one fades out, the other fades in.
    const loops = [makeLoopAudio(), makeLoopAudio()];

    const stinger = new Audio();
    stinger.loop = false;
    stinger.preload = 'auto';
    stinger.volume = STINGER_VOLUME;

    let theme = 'none';
    let activeIdx = 0;
    let activeTrack = null;
    let pendingLoop = null;
    const fadeIntervals = new WeakMap();
    const wrapHandlers = new WeakMap();
    // `${theme}/${track}` → seconds to continue from (HOST_AUDIO_RESUME tracks).
    const resumeAt = new Map();

    /**
     * Remember where the active loop goes silent (after its fade-out) so it
     * can continue from there next time.
     */
    function rememberPosition() {
        const a = loops[activeIdx];
        if (!activeTrack || !HOST_AUDIO_RESUME.has(activeTrack)) return;
        const pos = a.currentTime + FADE_MS / 1000;
        // Too close to the end: the wrap would fire right away, start over.
        const fits = Number.isFinite(a.duration) && pos < a.duration - 1;
        resumeAt.set(`${theme}/${activeTrack}`, fits ? pos : 0);
    }

    function resumePosition(track) {
        return HOST_AUDIO_RESUME.has(track) ? resumeAt.get(`${theme}/${track}`) || 0 : 0;
    }

    function cancelFade(audio) {
        const id = fadeIntervals.get(audio);
        if (id !== undefined) {
            clearInterval(id);
            fadeIntervals.delete(audio);
        }
    }

    /**
     * Linearly ramp `audio.volume` from its current value to `to` over
     * `durationMs`. Cancels any ramp already in progress on this element.
     * @param {HTMLAudioElement} audio
     * @param {number} to
     * @param {number} durationMs
     * @param {Function} [onDone]
     */
    function rampVolume(audio, to, durationMs, onDone) {
        cancelFade(audio);
        if (durationMs <= 0) {
            audio.volume = clamp01(to);
            if (onDone) onDone();
            return;
        }
        const from = audio.volume;
        const steps = Math.max(1, Math.round(durationMs / FADE_TICK_MS));
        let step = 0;
        const id = setInterval(() => {
            step++;
            const t = step / steps;
            audio.volume = clamp01(from + (to - from) * t);
            if (step >= steps) {
                audio.volume = clamp01(to);
                clearInterval(id);
                fadeIntervals.delete(audio);
                if (onDone) onDone();
            }
        }, FADE_TICK_MS);
        fadeIntervals.set(audio, id);
    }

    // `timeupdate` fires only every ~250 ms, so a wrap started by it alone
    // lands up to that late (an audible hiccup at the loop seam). Inside this
    // window before the wrap point a timer takes over for an on-time restart;
    // `timeupdate` stays the fallback, since timers are throttled in
    // background tabs.
    const WRAP_TIMER_WINDOW_S = 0.6;

    function detachWrap(audio) {
        const h = wrapHandlers.get(audio);
        if (h) {
            audio.removeEventListener('timeupdate', h.check);
            clearTimeout(h.timer);
            wrapHandlers.delete(audio);
        }
    }

    /**
     * Schedule the loop wrap: when the active element reaches its last
     * `FADE_MS`, kick off a crossfade into a fresh playback of the same
     * track on the other element. Loop files carry `FADE_MS` of extra audio
     * past their seam (see audio/themes/<theme>/CUTS.md), so the restart has
     * to start exactly there. Skips when duration is unknown / zero (empty
     * stub files), so the engine stays silent rather than thrashing.
     * @param {HTMLAudioElement} audio
     * @param {string} track
     */
    function attachWrap(audio, track) {
        detachWrap(audio);
        const h = { check: null, timer: undefined };
        h.check = () => {
            // Paused mid-file means someone else took over; at the very end
            // the element may already report paused, so `ended` still wraps.
            if (audio.paused && !audio.ended) return;
            if (!audio.duration || !Number.isFinite(audio.duration)) return;
            if (audio.duration <= FADE_MS / 1000) return; // too short to wrap
            const lead = audio.duration - audio.currentTime - FADE_MS / 1000;
            if (lead <= 0.005) {
                detachWrap(audio);
                crossfadeToTrack(track);
            } else if (lead < WRAP_TIMER_WINDOW_S) {
                clearTimeout(h.timer);
                h.timer = setTimeout(h.check, (lead / (audio.playbackRate || 1)) * 1000);
            }
        };
        audio.addEventListener('timeupdate', h.check);
        wrapHandlers.set(audio, h);
    }

    /**
     * Start `track` on the inactive element with a fade-in, while fading
     * out the currently-active element. Used for both new-track transitions
     * and same-track loop wraps.
     * @param {string} track
     * @param {number} [startAt] - seconds into the file; a wrap starts at 0.
     *   Set before the new source has loaded, the browser seeks there on load.
     */
    function crossfadeToTrack(track, startAt = 0) {
        if (theme === 'none' || !HOST_AUDIO_LOOPS.has(track)) return;
        const next = (activeIdx + 1) % 2;
        const incoming = loops[next];
        const outgoing = loops[activeIdx];

        cancelFade(incoming);
        detachWrap(incoming);
        incoming.src = audioFilePath(theme, track);
        incoming.currentTime = startAt;
        incoming.volume = 0;
        const p = incoming.play();
        if (p && typeof p.catch === 'function') {
            p.catch(() => {
                /* autoplay blocked or empty file */
            });
        }

        rampVolume(incoming, LOOP_VOLUME, FADE_MS);
        // The outgoing element is on its way out: its pending wrap must not
        // fire during the fade and restart the track we are leaving.
        detachWrap(outgoing);
        if (!outgoing.paused) {
            const tail = outgoing;
            rampVolume(tail, 0, FADE_MS, () => tail.pause());
        }

        activeIdx = next;
        activeTrack = track;
        attachWrap(incoming, track);
    }

    let pendingOnEnd = null;
    let stingerStartedAt = 0;
    let stingerSafetyTimer = null;
    // Minimum visible-transition duration so empty stub files (which fire
    // 'error' immediately, or never) still give the veil time to read on
    // screen. Long enough to read 1-3 short category chips on the priming
    // veil. Real stingers (2-4 s) exceed this and fire onEnd naturally.
    const MIN_STINGER_HOLD_MS = 1800;
    // Hard ceiling: if neither 'ended' nor 'error' fires by this point we
    // assume the file is unplayable and proceed anyway. Set well above the
    // README's "2-4 second" stinger spec.
    const MAX_STINGER_WAIT_MS = 6000;

    function flushPending() {
        // Idempotent — multiple events ('ended', 'error', play().catch(),
        // safety timer) can race; only the first call does work.
        if (stingerSafetyTimer) {
            clearTimeout(stingerSafetyTimer);
            stingerSafetyTimer = null;
        }
        const cb = pendingOnEnd;
        const next = pendingLoop;
        if (!cb && !next) return;
        pendingOnEnd = null;
        pendingLoop = null;
        const elapsed = Date.now() - stingerStartedAt;
        const remaining = Math.max(0, MIN_STINGER_HOLD_MS - elapsed);
        const finish = () => {
            if (cb) {
                try {
                    cb();
                } catch {
                    /* swallow */
                }
            }
            if (next) crossfadeToTrack(next, resumePosition(next));
        };
        if (remaining > 0) setTimeout(finish, remaining);
        else finish();
    }

    stinger.addEventListener('ended', flushPending);
    stinger.addEventListener('error', flushPending);

    return {
        getTheme() {
            return theme;
        },
        getCurrentTrack() {
            return activeTrack;
        },
        setTheme(newTheme) {
            if (newTheme === theme) return;
            theme = newTheme;
            preloadAudioCache([newTheme]);
            // Clear activeTrack so the next playLoop call crossfades into
            // the new theme's source even if the track id is the same.
            // The element keeps playing the old-theme audio in the
            // meantime; the upcoming crossfade fades it out.
            activeTrack = null;
        },
        playLoop(track) {
            if (theme === 'none' || !HOST_AUDIO_LOOPS.has(track)) return;
            if (activeTrack === track && !loops[activeIdx].paused) return;
            pendingLoop = null;
            crossfadeToTrack(track, resumePosition(track));
        },
        /**
         * Plays a stinger (one-shot) in isolation. Optional `followLoop` is
         * crossfaded in when the stinger ends; optional `onEnd` fires at the
         * same moment, *before* the loop's crossfade starts — this is the
         * sync point for a visual reveal (e.g. veil drop + question fly-in).
         *
         * 'final' is a universal one-shot played from `audio/final.opus`
         * regardless of the current theme; it never has a follow-up.
         * @param {string} track
         * @param {string|null} [followLoop]
         * @param {Function} [onEnd]
         */
        playStinger(track, followLoop, onEnd) {
            const isUniversal = track === 'final';
            const silent = !isUniversal && theme === 'none';
            if (!isUniversal && !silent && !HOST_AUDIO_STINGERS.has(track)) return;
            // Quick fade-out on whichever loop is playing so the stinger
            // doesn't fight it. 250 ms is short enough to feel like a
            // hand-off rather than a pause. Also when silent: the lobby loop
            // is still running when the vote locks to "Keine Musik".
            rememberPosition();
            for (const a of loops) {
                detachWrap(a);
                if (a.paused) {
                    cancelFade(a);
                    a.volume = 0;
                } else {
                    rampVolume(a, 0, FADE_MS, () => a.pause());
                }
            }
            activeTrack = null;
            if (silent) {
                // No audio path — but still fire onEnd so visual transitions
                // proceed even when the host picked "Keine Musik".
                pendingOnEnd = onEnd || null;
                pendingLoop = null;
                stingerStartedAt = Date.now();
                flushPending();
                return;
            }
            stinger.src = isUniversal ? HOST_AUDIO_FINAL_PATH : audioFilePath(theme, track);
            stinger.currentTime = 0;
            stinger.volume = STINGER_VOLUME;
            pendingLoop = followLoop || null;
            pendingOnEnd = onEnd || null;
            stingerStartedAt = Date.now();
            // Hard ceiling: some browsers neither 'end' nor 'error' on a
            // 0-byte stub. Force-flush after MAX_STINGER_WAIT_MS so the
            // visual transition still proceeds.
            if (stingerSafetyTimer) clearTimeout(stingerSafetyTimer);
            stingerSafetyTimer = setTimeout(flushPending, MAX_STINGER_WAIT_MS);
            const p = stinger.play();
            if (p && typeof p.catch === 'function') {
                p.catch(() => flushPending());
            }
        },
        stop() {
            pendingLoop = null;
            pendingOnEnd = null;
            activeTrack = null;
            if (stingerSafetyTimer) {
                clearTimeout(stingerSafetyTimer);
                stingerSafetyTimer = null;
            }
            for (const a of loops) {
                cancelFade(a);
                detachWrap(a);
                a.pause();
                a.volume = 0;
            }
            cancelFade(stinger);
            stinger.pause();
        },
    };
}

let hostMusicEngine = null;
let hostMusicVoteTally = {
    arcade: 0,
    cinematic: 0,
    modern_minimal: 0,
    classical: 0,
    lofi: 0,
    none: 0,
};
let hostMusicLocked = false;
let hostMusicWinner = null;
// Lobby music is host-controlled (separate from the in-game vote). The teacher
// can switch themes in class to glimpse each, including "Keine".
let hostLobbyMusicTheme = LOBBY_HOST_MUSIC_DEFAULT;
// Pending wait of lockHostMusicVote(): {promise, resolve} until the verdict.
let hostMusicLockWait = null;
// Upper bound for that wait; on a slower link the game starts in the lobby theme.
const HOST_MUSIC_LOCK_WAIT_MS = 1000;

/**
 * Locks the music vote and resolves once the server has announced the
 * winner, so the first stinger already plays in the winning theme (or stays
 * silent). Concurrent calls (a double click) share one wait.
 * @returns {Promise<void>}
 */
function lockHostMusicVote() {
    if (hostMusicLocked || !hostWs || hostWs.readyState !== WebSocket.OPEN) {
        return Promise.resolve();
    }
    if (!hostMusicLockWait) {
        let resolve;
        const promise = new Promise((r) => (resolve = r));
        hostMusicLockWait = { promise, resolve };
        setTimeout(settleHostMusicLock, HOST_MUSIC_LOCK_WAIT_MS);
        hostWs.send(JSON.stringify({ type: 'lock_music_vote' }));
    }
    return hostMusicLockWait.promise;
}

function settleHostMusicLock() {
    if (!hostMusicLockWait) return;
    hostMusicLockWait.resolve();
    hostMusicLockWait = null;
}

/**
 * Returns an array of non-host players from quizState.
 * @returns {Array<object>} Array of player objects excluding the host.
 */
function getNonHostPlayers() {
    if (!hostGlobalQuizState) return [];
    return Object.values(hostGlobalQuizState.players);
}

/**
 * Returns only connected players (for answer counting).
 * @returns {Array<object>} Array of connected player objects.
 */
function getConnectedNonHostPlayers() {
    return getNonHostPlayers().filter((p) => p.isConnected !== false);
}

/**
 * Who could answer the question that just ended: everyone connected, and
 * those who answered before they dropped out.
 * @returns {object[]}
 */
function answerers() {
    return getNonHostPlayers().filter((p) => p.hasAnswered || p.isConnected !== false);
}

/**
 * True iff every currently-connected player has submitted for the active
 * question. Used as the end-of-round trigger instead of a raw count: a
 * count-based check would falsely fire when an answered player disconnects,
 * because their answer stays in `answersReceived` while they drop out of
 * the connected total — cutting off players who hadn't answered yet.
 * @returns {boolean}
 */
function allConnectedAnswered() {
    const connected = getConnectedNonHostPlayers();
    if (connected.length === 0) return false;
    return connected.every((p) => p.hasAnswered === true);
}

/**
 * All players, best first, with their places (equal points, equal place).
 * @returns {Array<{name: string, avatar: string, score: number, rank: number}>}
 */
function getLeaderboardData() {
    const sorted = getNonHostPlayers().toSorted((a, b) => b.score - a.score);
    const ranks = competitionRanks(sorted.map((p) => p.score));
    return sorted.map((p, i) => ({
        name: p.name,
        avatar: p.avatar || '',
        score: p.score,
        rank: ranks[i],
    }));
}

/**
 * "11 von 25 haben alle drei gefunden"
 * @param {object} question
 * @returns {string}
 */
function solutionSummary(question) {
    const players = answerers();
    const full = players.filter((p) => p.share === 1).length;
    const verb = full === 1 ? 'hat' : 'haben';
    const count = `${full} von ${players.length}`;
    if (question.liveMatching) return `${count} ${verb} alle Paare gefunden`;
    const rights = question.shuffledCorrect.length;
    return rights === 1 ? `${count} richtig` : `${count} ${verb} ${allOf(rights)} gefunden`;
}

/** Everyone's place after the round, and how many places they moved up. */
function updatePlaces() {
    const sorted = getNonHostPlayers().toSorted((a, b) => b.score - a.score);
    const ranks = competitionRanks(sorted.map((p) => p.score));
    for (const [i, p] of sorted.entries()) {
        p.up = p.rank ? Math.max(0, p.rank - ranks[i]) : 0;
        p.rank = ranks[i];
    }
}

/**
 * Share of right answers over some rounds, all players together.
 * @param {Array<{sum: number, count: number}>} rounds
 * @returns {number} percent
 */
function percentOf(rounds) {
    const sum = rounds.reduce((a, r) => a + r.sum, 0);
    const count = rounds.reduce((a, r) => a + r.count, 0);
    return count > 0 ? Math.round((sum / count) * 100) : 0;
}

/**
 * One line of a ranking: place, figure, name, points.
 * @param {{name: string, avatar: string, score: number, rank: number}} p
 * @param {number} index - position in the list, for the order of entrance
 * @returns {HTMLLIElement}
 */
function rankRow(p, index) {
    const li = make('li', 'rank-row');
    li.dataset.rank = String(p.rank);
    li.style.setProperty('--i', String(index));
    li.append(
        make('span', 'player-rank', String(p.rank)),
        avatarSpan(p.avatar),
        make('span', 'player-name', p.name),
        make('span', 'player-score', formatPoints(p.score))
    );
    return li;
}

/**
 * Returns the count of connected players.
 * @returns {number} Number of connected players.
 */
function getNonHostPlayerCount() {
    return getConnectedNonHostPlayers().length;
}

/**
 * Initializes all features and event listeners for the host role.
 * @param reconnectInfo
 */
/**
 * Cards of a library deck that can be played live: multiple choice and
 * matching (free text stays in the study app).
 * @param {{types?: {multipleChoice?: number, matching?: number}}} deck
 * @returns {number}
 */
function livePlayableCount(deck) {
    return (deck.types?.multipleChoice ?? 0) + (deck.types?.matching ?? 0);
}

/**
 * "alle drei", "beide": all right answers of a question, in words.
 * @param {number} n
 * @returns {string}
 */
function allOf(n) {
    if (n === 2) return 'beide';
    const words = ['drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn'];
    return `alle ${words[n - 3] ?? n}`;
}

/**
 * @param {string} text
 * @returns {string}
 */
function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Points as shown on the screens: rounded, thousands parted by a thin space.
 * @param {number} points
 * @returns {string}
 */
function formatPoints(points) {
    return Math.round(points).toLocaleString('de-DE').replaceAll('.', '\u202F');
}

/**
 * "1 Punkt", "742 Punkte"
 * @param {number} points
 * @returns {string}
 */
function pointsText(points) {
    return `${formatPoints(points)} ${Math.round(points) === 1 ? 'Punkt' : 'Punkte'}`;
}

/**
 * An element with a class and a text.
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function make(tag, className = '', text = '') {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
}

/**
 * A player's figure; decorative, the name beside it says who it is.
 * @param {string} [avatar]
 * @returns {HTMLElement}
 */
function avatarSpan(avatar) {
    const span = make('span', 'player-avatar', avatar || '🧑');
    span.setAttribute('aria-hidden', 'true');
    return span;
}

/**
 * The coloured letter of an option, the same on the board and on the phones.
 * @param {number} index
 * @returns {HTMLElement}
 */
function letterBadge(index) {
    const badge = make('span', 'option-letter', optionLetter(index));
    badge.dataset.letter = optionLetter(index);
    return badge;
}

/**
 * @param {string} text
 * @param {'found'|'missed'|'extra'|'plain'} state
 * @returns {HTMLLIElement}
 */
function answerRow(text, state) {
    const li = make('li', 'answer-row');
    li.dataset.state = state;
    li.append(make('span', 'option-text', text));
    const words = { found: 'gefunden', missed: 'hat gefehlt', extra: 'passt nicht' };
    if (words[state]) {
        const word = make('small', '', words[state]);
        if (state === 'found') word.append(globalThis.symbols.levelMark(3, 24, 'check'));
        li.append(word);
    }
    return li;
}

/** The verdicts on the phone. "Noch nicht richtig" names the step that is left. */
const VERDICTS = {
    correct: 'Richtig!',
    partial: 'Teilweise richtig',
    incorrect: 'Noch nicht richtig',
    none: 'Keine Antwort',
};

/**
 * @param {number} found - right ones among the chosen
 * @param {number} rights - how many are right
 * @param {number} chosen - how many were chosen
 * @returns {'correct'|'partial'|'incorrect'|'none'}
 */
function verdictOf(found, rights, chosen) {
    if (chosen === 0) return 'none';
    if (found === 0) return 'incorrect';
    return found === rights && chosen === found ? 'correct' : 'partial';
}

/**
 * The line under the verdict: how many were found, or what follows below.
 * @param {string} state
 * @param {{found: number, wrong: number, rights: number, matching: boolean}} n
 * @returns {string}
 */
function verdictLine(state, { found, wrong, rights, matching }) {
    if (state === 'correct') {
        if (rights === 1) return '';
        return `${capitalize(allOf(rights))} ${matching ? 'Paare ' : ''}gefunden.`;
    }
    if (state === 'partial') {
        const extra = wrong === 1 ? '1 passt nicht' : `${wrong} passen nicht`;
        if (rights === 1) return `Gefunden, aber ${extra}`;
        const count = found === rights ? capitalize(allOf(rights)) : `${found} von ${rights}`;
        return wrong > 0 ? `${count} gefunden, ${extra}` : `${count} gefunden`;
    }
    return rights === 1 ? 'Richtig ist' : 'Richtig sind';
}

/**
 * The right options, and the ticked ones that do not fit, with the same
 * letters as on the board.
 * @param {Set<number>} right
 * @param {Set<number>} chosen
 * @returns {HTMLUListElement}
 */
function optionRows(right, chosen) {
    const anyFound = [...chosen].some((i) => right.has(i));
    const list = make('ul', 'answer-rows');
    for (const [index, option] of playerCurrentQuestionOptions.entries()) {
        let state = right.has(index) ? 'missed' : 'extra';
        if (right.has(index) && chosen.has(index)) state = 'found';
        // With nothing found the list simply says what is right.
        if (!anyFound) state = 'plain';
        if (!right.has(index) && (!anyFound || !chosen.has(index))) continue;
        const row = answerRow(option, state);
        row.prepend(letterBadge(index));
        list.append(row);
    }
    return list;
}

/**
 * The right pairs of a matching question.
 * @param {number[]} correct - flat index pairs
 * @param {Set<string>} chosen - the player's pairs as "term:assignment"
 * @returns {HTMLUListElement}
 */
function pairRows(correct, chosen) {
    const options = playerCurrentQuestionOptions;
    const keys = [...pairKeys(correct)];
    const anyFound = keys.some((key) => chosen.has(key));
    const list = make('ul', 'answer-rows');
    for (const key of keys) {
        const [l, r] = key.split(':').map(Number);
        let state = 'plain';
        if (anyFound) state = chosen.has(key) ? 'found' : 'missed';
        list.append(answerRow(`${options[l]} → ${options[r]}`, state));
    }
    return list;
}

/**
 * The level that a share of right answers stands for; the same steps as the
 * progress page of the study app (cards.js: percentLevel).
 * @param {number} percent
 * @returns {0|1|2|3}
 */
function percentLevel(percent) {
    if (percent >= 85) return 3;
    if (percent >= 60) return 2;
    return percent >= 30 ? 1 : 0;
}

/**
 * @param {string} text
 * @returns {HTMLSpanElement}
 */
function textSpan(text) {
    const span = document.createElement('span');
    span.textContent = text;
    return span;
}

/**
 * The answer key of a question for the host's question list: its options with
 * the correct ones marked, or a matching card's pairs (a distractor is listed
 * as fitting no term).
 * @param {object} q
 * @returns {string} HTML <li> items
 */
function answerListHtml(q) {
    if (Array.isArray(q.pairs)) {
        return q.pairs
            .map((p) =>
                typeof p.left === 'string'
                    ? `<li>${sanitizeHTML(p.left)} → ${sanitizeHTML(p.right)}</li>`
                    : `<li>${sanitizeHTML(p.right)} (passt zu keinem Begriff)</li>`
            )
            .join('');
    }
    const correctSet = new Set(q.correct);
    return q.options
        .map(
            (o, i) =>
                `<li class="${correctSet.has(i) ? 'is-correct' : ''}">${sanitizeHTML(o)}${correctSet.has(i) ? '<span class="sr-only"> (richtig)</span>' : ''}</li>`
        )
        .join('');
}

/**
 * "12 Multiple-Choice-Fragen", or "15 Fragen (12 Multiple Choice, 3 Zuordnung)"
 * when the set mixes both kinds.
 * @param {Array<object>} questions
 * @returns {string}
 */
function describeQuestionMix(questions) {
    const matching = questions.filter((q) => Array.isArray(q.pairs)).length;
    const mc = questions.length - matching;
    if (matching === 0)
        return mc === 1 ? '1 Multiple-Choice-Frage' : `${mc} Multiple-Choice-Fragen`;
    if (mc === 0) return matching === 1 ? '1 Zuordnungsfrage' : `${matching} Zuordnungsfragen`;
    return `${questions.length} Fragen (${mc} Multiple Choice, ${matching} Zuordnung)`;
}

/** Current host importer used by the library picker (see setupLibraryPicker). */
let libraryPickerImport = null;

/**
 * "Aus der Bibliothek" on the host setup: lists the library decks that contain
 * multiple-choice questions and feeds the chosen one through the same import
 * as a file upload — a teacher no longer has to download a ZIP from the
 * library just to upload it again here. Stays hidden when the manifest can't
 * be loaded (offline, or served without decks/).
 * @param {(files: File[]) => Promise<void>} importFiles - the host's file importer
 */
async function setupLibraryPicker(importFiles) {
    // "Neues Quiz hosten" re-runs host setup with a fresh importer (bound to
    // the fresh quiz state): always import through the latest one, but build
    // the list and listeners only once.
    libraryPickerImport = importFiles;
    const wrap = document.querySelector('#library-picker');
    const select = document.querySelector('#library-deck-select');
    const status = document.querySelector('#file-status');
    if (!wrap || !select || wrap.dataset.ready) return;
    wrap.dataset.ready = '1';

    let decks = [];
    try {
        const res = await fetch('decks/library.json', { cache: 'no-cache' });
        if (!res.ok) return;
        const manifest = sanitizeParsedJSON(await res.json());
        decks = (manifest && Array.isArray(manifest.decks) ? manifest.decks : []).filter(
            (d) => d && typeof d.filename === 'string' && livePlayableCount(d) > 0
        );
    } catch {
        return;
    }
    if (decks.length === 0) return;

    for (const deck of decks.toSorted((a, b) => String(a.title).localeCompare(b.title, 'de'))) {
        const option = document.createElement('option');
        option.value = deck.id;
        option.textContent = `${deck.title} (${livePlayableCount(deck)} Fragen)`;
        select.append(option);
    }
    wrap.classList.remove('hidden');

    // Choosing a deck loads it. Stepping through the list with the arrow keys
    // starts several loads: only the last one counts.
    let latest = 0;
    select.addEventListener('change', async () => {
        const deck = decks.find((d) => d.id === select.value);
        if (!deck) return;
        const turn = ++latest;
        status.textContent = 'Lädt …';
        try {
            const url = `decks/${encodeURIComponent(deck.filename)}?v=${encodeURIComponent(deck.version)}`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            if (turn !== latest) return;
            const isZip = /\.zip$/i.test(deck.filename);
            await libraryPickerImport([
                new File([blob], deck.filename, {
                    type: isZip ? 'application/zip' : 'application/json',
                }),
            ]);
        } catch (error) {
            if (turn !== latest) return;
            console.error('Library deck could not be loaded:', error);
            status.textContent = '';
            showMessage('Das Deck konnte nicht geladen werden.', 'error');
        }
    });
}

async function initializeHostFeatures(reconnectInfo) {
    // logger.log("Initializing Host Features. Initialized flag:", isHostInitialized);
    // Initialize quiz state if not already set
    if (!hostGlobalQuizState) {
        hostGlobalQuizState = {
            currentQuestionIndex: 0,
            questions: [], // Stores original questions
            shuffledQuestions: [], // Stores shuffled questions for the current quiz session
            players: {}, // Player structure includes score and answer time
            answersReceived: 0,
            isQuestionActive: false,
            // Set when the host arms "Letzte Frage" — the next question to
            // finish is treated as the final one (podium + applause), even if
            // questions remain. Drives `isFinal`/`isFinalQ` below so players
            // also receive the final leaderboard payload.
            endRequested: false,
            roomId: null, // This will be the 4-digit alphanumeric code
            durationMin: 20, // Minimum question duration in seconds
            durationMax: 40, // Maximum question duration in seconds
            questionDurations: [], // Per-question durations (computed at quiz start)
            // Category filter (post-import). `selectedCategories` is the active
            // subset of labels the host kept; `knownCategories` tracks every
            // label seen so a follow-up import defaults brand-new ones to "on".
            // Both null until first reconciled.
            selectedCategories: null,
            knownCategories: null,
            // What the server believes the room is doing ('lobby' |
            // 'question' | 'result' | 'final'); drives restore after a server
            // restart and whether lobby-only actions (renaming) are offered.
            serverPhase: 'lobby',
            finalRevealed: false,
            // Seconds already elapsed when a question was re-sent after a
            // reconnect; added to the server's (restarted) elapsed time so
            // speed bonuses stay fair.
            questionTimeOffsetSec: 0,
            // Per finished question: its topics and what the class got right
            // (share 0–1 per player). Feeds the class result and the board
            // "Was sitzt schon?".
            rounds: [],
            classGoal: loadClassGoal(),
        };
    }
    // The board has its own light/dark choice, light by default.
    globalThis.useBoardTheme?.();
    if (!hostMusicEngine) hostMusicEngine = createMusicEngine();

    const quizState = hostGlobalQuizState;
    // Cache DOM elements for performance
    const jsonFileInput = document.querySelector('#json-file');
    const fileStatus = document.querySelector('#file-status');
    const questionForm = document.querySelector('#question-form');
    const questionText = document.querySelector('#question-text');
    const addOptionBtn = document.querySelector('#add-option-btn');
    const questionsContainer = document.querySelector('#questions-container');
    const durationMinInput = document.querySelector('#question-duration-min');
    const durationMaxInput = document.querySelector('#question-duration-max');
    const startQuizBtn = document.querySelector('#start-quiz-btn');
    const qrContainer = document.querySelector('#qr-container');
    const hostSetup = document.querySelector('#host-setup');
    const qrcodeElement = document.querySelector('#qrcode');
    const roomIdElement = document.querySelector('#room-id');
    const joinLinkElement = document.querySelector('#join-link');
    const joinLinkModalElement = document.querySelector('#join-link-modal');
    const playerCountElement = document.querySelector('#player-count');
    const playersList = document.querySelector('#players-list');
    const startQuestionsBtn = document.querySelector('#start-questions-btn');
    const hostQuestionDisplay = document.querySelector('#host-question-display');
    const currentQuestionTextEl = document.querySelector('#current-question-text');
    const currentQuestionCodeEl = document.querySelector('#current-question-code');
    const hostCurrentOptionsEl = document.querySelector('#host-current-options');
    const questionCounterEl = document.querySelector('#question-counter');
    const solutionSummaryEl = document.querySelector('#solution-summary');
    const timerBar = document.querySelector('#timer-bar');
    const timerSeconds = document.querySelector('#timer-seconds');
    const answersCount = document.querySelector('#answers-count');
    const totalPlayers = document.querySelector('#total-players');
    const hostScoreboardEl = document.querySelector('#host-scoreboard');
    const scoreboardListEl = document.querySelector('#scoreboard-list');
    const showStandingsBtn = document.querySelector('#show-standings-btn');
    const showNextBtn = document.querySelector('#show-next-btn');
    const showLastBtn = document.querySelector('#show-last-btn');
    const showResultsBtn = document.querySelector('#show-results-btn');
    const hostResults = document.querySelector('#host-results');
    const leaderboard = document.querySelector('#leaderboard');
    const showTopicsBtn = document.querySelector('#show-topics-btn');
    const hostTopics = document.querySelector('#host-topics');
    const newQuizBtn = document.querySelector('#new-quiz-btn');
    const lobbyMusicSelect = document.querySelector('#host-lobby-music-select');
    const classGoalInput = document.querySelector('#class-goal');
    const classGoalShown = document.querySelector('#class-goal-shown');

    /**
     * Show one screen of the host: the preparation or one board.
     * @param {HTMLElement} screen
     */
    function showScreen(screen) {
        for (const el of [
            hostSetup,
            qrContainer,
            hostQuestionDisplay,
            hostScoreboardEl,
            hostResults,
            hostTopics,
        ]) {
            el.classList.toggle('hidden', el !== screen);
        }
    }

    /** The waiting room with code, players and music. */
    function openWaitingRoom() {
        showScreen(qrContainer);
        roomIdElement.textContent = quizState.roomId;
        generateQRCode(updateJoinLink(hostRoomId));
        const { percent, shown } = quizState.classGoal;
        document.querySelector('#lobby-goal').textContent = shown ? `Klassenziel ${percent} %` : '';
        renderHostMusicStatus();
        startHostLobbyMusic();
        sendCategoriesToServer();
    }

    // Set default duration input values
    durationMinInput.value = quizState.durationMin;
    durationMaxInput.value = quizState.durationMax;
    classGoalInput.value = quizState.classGoal.percent;
    classGoalShown.checked = quizState.classGoal.shown;

    // Only set up event listeners once
    if (!isHostInitialized) {
        // logger.log("Setting up host event listeners for the first time.");

        // Validates a single MC question; freetext (no options/correct) is filtered out
        const isValidMCQuestion = (q) =>
            q &&
            typeof q.question === 'string' &&
            q.question.trim().length > 0 &&
            Array.isArray(q.options) &&
            q.options.length > 0 &&
            q.options.every((o) => typeof o === 'string') &&
            Array.isArray(q.correct) &&
            q.correct.length > 0 &&
            q.correct.every((idx) => Number.isInteger(idx) && idx >= 0 && idx < q.options.length);

        // Pulls the candidate-card array from a parsed deck blob, regardless of
        // whether it's a bare array, `{cards:[...]}`, or `{questions:[...]}`.
        const getCandidates = (data) => {
            if (Array.isArray(data)) return data;
            if (data && Array.isArray(data.cards)) return data.cards;
            if (data && Array.isArray(data.questions)) return data.questions;
            return [];
        };

        // Cards that can be played live (array or {cards:[...]}): multiple
        // choice and matching. Free text stays in the study app.
        const extractPlayable = (data) =>
            getCandidates(data).filter((q) =>
                Array.isArray(q?.pairs) ? isValidMatchingQuestion(q) : isValidMCQuestion(q)
            );

        // Reads a single File as text
        const readFileText = (file) => file.text();

        // Reads a single File as ArrayBuffer
        const readFileBuffer = (file) => file.arrayBuffer();

        // Processes a list of Files (JSON or ZIP), aggregates MC questions
        const importFiles = async (files) => {
            if (!files || files.length === 0) return;
            const collected = [];
            let processedFiles = 0;
            let skippedFreetext = 0;
            let failedFiles = 0;

            for (const file of files) {
                const isJson =
                    file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
                const isZip =
                    file.type === 'application/zip' || file.name.toLowerCase().endsWith('.zip');
                if (!isJson && !isZip) {
                    failedFiles++;
                    continue;
                }

                try {
                    if (isZip) {
                        if (typeof JSZip === 'undefined') {
                            fileStatus.textContent =
                                'ZIP-Unterstützung nicht verfügbar (JSZip nicht geladen).';
                            return;
                        }
                        const buffer = await readFileBuffer(file);
                        const zip = await JSZip.loadAsync(buffer);
                        const entries = [];
                        for (const [relPath, entry] of Object.entries(zip.files)) {
                            // manifest.json holds the deck's meta, no cards.
                            const base = relPath.split('/').pop().toLowerCase();
                            if (!entry.dir && base.endsWith('.json') && base !== 'manifest.json') {
                                entries.push(entry);
                            }
                        }
                        for (const entry of entries) {
                            try {
                                const content = await entry.async('string');
                                const data = JSON.parse(content);
                                const playable = extractPlayable(data);
                                const total = getCandidates(data).length;
                                skippedFreetext += Math.max(0, total - playable.length);
                                collected.push(...playable);
                                processedFiles++;
                            } catch {
                                failedFiles++;
                            }
                        }
                    } else {
                        const text = await readFileText(file);
                        const data = JSON.parse(text);
                        const playable = extractPlayable(data);
                        const total = getCandidates(data).length;
                        skippedFreetext += Math.max(0, total - playable.length);
                        collected.push(...playable);
                        processedFiles++;
                    }
                } catch (error) {
                    console.error('Import error:', error);
                    failedFiles++;
                }
            }

            if (collected.length > 0) {
                quizState.questions = collected;
                const parts = [
                    `Importiert: ${describeQuestionMix(collected)} aus ${processedFiles} Datei(en).`,
                ];
                // Free text can't be scored live; it stays in the study app.
                if (skippedFreetext > 0)
                    parts.push(`${skippedFreetext} Freitext-Karte(n) übersprungen.`);
                if (failedFiles > 0) parts.push(`${failedFiles} Datei(en) fehlgeschlagen.`);
                fileStatus.textContent = parts.join(' ');
            } else {
                quizState.questions = [];
                fileStatus.textContent =
                    'Keine spielbaren Fragen gefunden. Live gespielt werden Multiple-Choice- und Zuordnungsfragen.';
            }
            // Render first so the category filter reconciles against the new
            // pool, then push the (reconciled) selection to the server.
            renderQuestionsList();
            sendCategoriesToServer();
        };

        // File input change
        jsonFileInput.addEventListener('change', (event) => {
            importFiles([...(event.target.files || [])]);
            event.target.value = '';
        });

        // Drag-and-drop on the drop zone
        const quizDropZone = document.querySelector('#quiz-drop-zone');
        if (quizDropZone) {
            quizDropZone.addEventListener('dragenter', (e) => {
                e.preventDefault();
                quizDropZone.classList.add('drag-over');
            });
            quizDropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                quizDropZone.classList.add('drag-over');
            });
            quizDropZone.addEventListener('dragleave', (e) => {
                e.preventDefault();
                if (!quizDropZone.contains(e.relatedTarget)) {
                    quizDropZone.classList.remove('drag-over');
                }
            });
            quizDropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                quizDropZone.classList.remove('drag-over');
                const files = e.dataTransfer && e.dataTransfer.files;
                if (files && files.length > 0) {
                    importFiles([...files]);
                }
            });
        }

        document
            .querySelector('#own-file-btn')
            .addEventListener('click', () => jsonFileInput.click());

        setupLibraryPicker(importFiles);

        // Category filter: "select all / deselect all" toggle
        const categoryToggleAllBtn = document.querySelector('#category-filter-toggle-all');
        if (categoryToggleAllBtn) {
            categoryToggleAllBtn.addEventListener('click', toggleAllCategories);
        }

        // Event listener for adding new option input fields
        addOptionBtn.addEventListener('click', () => {
            const optionGroups = questionForm.querySelectorAll('.option-group');
            const newIndex = optionGroups.length + 1;
            const optionGroup = document.createElement('div');
            optionGroup.className = 'option-group';
            optionGroup.innerHTML = `<input type="text" class="option-input" placeholder="Antwort ${newIndex}" aria-label="Antwort ${newIndex}"><label><input type="checkbox" class="correct-checkbox" aria-label="Antwort ${newIndex} ist richtig"> richtig</label>`;
            addOptionBtn.parentElement.before(optionGroup);
        });

        // Event listener for submitting a new question
        questionForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const question = questionText.value.trim();
            if (!question) {
                showMessage('Bitte gib eine Frage ein.', 'error');
                return;
            }

            const optionInputs = questionForm.querySelectorAll('.option-input');
            const options = [];
            const correct = [];

            for (const inputEl of optionInputs) {
                const optionText = inputEl.value.trim();
                if (optionText) {
                    const currentIndex = options.length;
                    options.push(optionText);
                    const checkbox = inputEl.parentElement.querySelector('.correct-checkbox');
                    if (checkbox && checkbox.checked) {
                        correct.push(currentIndex);
                    }
                }
            }

            if (options.length < 2) {
                showMessage('Bitte gib mindestens zwei Antworten ein.', 'error');
                return;
            }
            if (correct.length === 0) {
                showMessage('Bitte hake mindestens eine richtige Antwort an.', 'error');
                return;
            }

            quizState.questions.push({ question, options, correct });
            questionText.value = '';
            for (const [index, group] of questionForm.querySelectorAll('.option-group').entries()) {
                const input = group.querySelector('.option-input');
                const checkbox = group.querySelector('.correct-checkbox');
                if (index < 2) {
                    if (input) input.value = '';
                    if (checkbox) checkbox.checked = false;
                } else {
                    group.remove();
                }
            }
            renderQuestionsList();
        });

        // Event listener for starting the quiz
        startQuizBtn.addEventListener('click', async () => {
            if (quizState.questions.length === 0) {
                showMessage('Bitte füge mindestens eine Frage hinzu.', 'error');
                return;
            }
            // Apply the category filter: only the selected categories' cards
            // are played. Empty selection means nothing to quiz on.
            const activeQuestions = getActiveQuestions();
            if (activeQuestions.length === 0) {
                showMessage('Bitte wähle mindestens ein Thema aus.', 'error');
                return;
            }
            const dMin = Number.parseInt(durationMinInput.value, 10);
            const dMax = Number.parseInt(durationMaxInput.value, 10);
            if (Number.isNaN(dMin) || Number.isNaN(dMax) || dMin < 5 || dMax > 80 || dMin > dMax) {
                showMessage('Bitte gültige Fragedauer eingeben: Min 5-80, Max >= Min.', 'error');
                return;
            }
            // Validate question and option lengths against server limits
            const MAX_QUESTION_LENGTH = 4000;
            const MAX_CODE_LENGTH = 4000;
            const MAX_OPTION_LENGTH = 500;
            const MAX_OPTIONS = 20;
            for (const [i, q] of activeQuestions.entries()) {
                if (q.question.length > MAX_QUESTION_LENGTH) {
                    showMessage(
                        `Frage ${i + 1} ist zu lang (${q.question.length}/${MAX_QUESTION_LENGTH} Zeichen).`,
                        'error'
                    );
                    return;
                }
                if (typeof q.code === 'string' && q.code.length > MAX_CODE_LENGTH) {
                    showMessage(
                        `Frage ${i + 1}: Code ist zu lang (${q.code.length}/${MAX_CODE_LENGTH} Zeichen).`,
                        'error'
                    );
                    return;
                }
                // A matching card's terms and assignments travel as options.
                const items = questionItems(q);
                if (items.length > MAX_OPTIONS) {
                    showMessage(
                        `Frage ${i + 1} hat zu viele Optionen (${items.length}/${MAX_OPTIONS}).`,
                        'error'
                    );
                    return;
                }
                const longOption = items.findIndex((o) => o.length > MAX_OPTION_LENGTH);
                if (longOption !== -1) {
                    showMessage(
                        `Frage ${i + 1}, Option ${longOption + 1} ist zu lang (${items[longOption].length}/${MAX_OPTION_LENGTH} Zeichen).`,
                        'error'
                    );
                    return;
                }
            }

            const goal = Number.parseInt(classGoalInput.value, 10);
            if (Number.isNaN(goal) || goal < 10 || goal > 100) {
                showMessage('Bitte ein Klassenziel von 10 bis 100 % eingeben.', 'error');
                return;
            }

            quizState.durationMin = dMin;
            quizState.durationMax = dMax;
            quizState.classGoal = { percent: goal, shown: classGoalShown.checked };
            saveClassGoal(quizState.classGoal);

            // Shuffle questions once when quiz starts (only the filtered set)
            quizState.shuffledQuestions = [...activeQuestions]; // Create a copy
            shuffleArray(quizState.shuffledQuestions);

            // Pre-compute per-question durations based on character count
            // (a code snippet has to be read too, so it counts). Matching
            // texts count 1.5×: each pair takes two taps, not one.
            const charCounts = quizState.shuffledQuestions.map((q) => {
                const itemChars = questionItems(q).reduce((sum, o) => sum + o.length, 0);
                return (
                    q.question.length +
                    (typeof q.code === 'string' ? q.code.length : 0) +
                    (Array.isArray(q.pairs) ? Math.round(itemChars * 1.5) : itemChars)
                );
            });
            const minChars = Math.min(...charCounts);
            const maxChars = Math.max(...charCounts);
            const charRange = maxChars - minChars;
            quizState.questionDurations = charCounts.map((count) => {
                if (charRange === 0) return Math.round((dMin + dMax) / 2);
                const t = (count - minChars) / charRange;
                return Math.round(dMin + t * (dMax - dMin));
            });

            // If we're already attached to a live room (host reloaded, then
            // re-uploaded questions), don't create a second one — just slide
            // back into the QR view in-place. Players stay in the lobby.
            if (hostRoomId && hostWs && hostWs.readyState === WebSocket.OPEN) {
                openWaitingRoom();
                return;
            }

            await initHostConnection();
        });

        // Event listener for starting questions (after players join)
        startQuestionsBtn.addEventListener('click', async () => {
            if (getNonHostPlayers().length === 0) {
                showMessage('Es sind noch keine Spieler beigetreten!', 'info');
                return;
            }
            if (getNonHostPlayerCount() === 0) {
                // Players joined earlier but are all offline right now.
                // Don't start a quiz nobody can answer — wait for at least
                // one to reconnect (or for the host to add more).
                showMessage(
                    'Alle Spieler sind aktuell offline. Bitte warte, bis mindestens ein Spieler wieder verbunden ist.',
                    'info'
                );
                return;
            }
            if (quizState.shuffledQuestions.length === 0) {
                showMessage(
                    'Es sind keine Fragen geladen. Bitte lade die Fragen erneut hoch.',
                    'error'
                );
                return;
            }
            // Lock the music vote at start. The dispatch handler wires the
            // engine to the winning theme before the first stinger plays.
            await lockHostMusicVote();
            // A second click while the first question is being set up
            // would restart it.
            if (quizState.isQuestionActive) return;
            // The actual hide-qr / show-question swap happens inside
            // startQuestion's reveal callback (after the new_question
            // stinger ends), not here, so the veil can cover the swap.
            quizState.currentQuestionIndex = 0;
            quizState.endRequested = false;
            quizState.rounds = [];
            await startQuestion();
        });

        // The solution stays until the teacher has explained it.
        showStandingsBtn.addEventListener('click', displayCurrentScoreboard);

        // Event listener for moving to the next question. The buttons stay
        // on screen until the next question is revealed (≥1.8 s later), so a
        // double click used to advance twice and silently skip a question:
        // hide them at once and ignore clicks while a question is starting.
        showNextBtn.addEventListener('click', async () => {
            if (quizState.isQuestionActive) return;
            hideRoundButtons();
            quizState.currentQuestionIndex++;
            await startQuestion();
        });

        // "Letzte Frage" — play one more question, then go straight to the
        // podium. Same as "Nächste Frage" but arms the finale so the next
        // question's results route everyone (host + players) into the final
        // celebration instead of another round.
        showLastBtn.addEventListener('click', async () => {
            if (quizState.isQuestionActive) return;
            hideRoundButtons();
            quizState.endRequested = true;
            quizState.currentQuestionIndex++;
            await startQuestion();
        });

        // Event listener for showing final results
        showResultsBtn.addEventListener('click', () => {
            hideRoundButtons();
            showFinalResults();
        });

        showTopicsBtn.addEventListener('click', displayTopics);

        lobbyMusicSelect.addEventListener('change', () =>
            setHostLobbyMusic(lobbyMusicSelect.value)
        );

        // Event listener for starting a new quiz. Ends the room, then reloads
        // into a fresh host setup: every host listener closes over this
        // game's quizState, and re-initialising in place left the old
        // handlers bound next to the new ones (each button fired twice) and
        // kept the finished game's locked music vote.
        newQuizBtn.addEventListener('click', () => {
            newQuizBtn.disabled = true;
            if (hostMusicEngine) hostMusicEngine.stop();
            clearActiveSession();
            let restarted = false;
            const restart = () => {
                if (restarted) return;
                restarted = true;
                try {
                    sessionStorage.setItem(HOST_RESTART_KEY, '1');
                } catch {
                    /* private mode: the reload lands on the role selection */
                }
                globalThis.location.reload();
            };
            // The page must not go away before the terminate frame has left,
            // so wait for the socket to close — but not forever.
            setTimeout(restart, 1500);
            if (hostWs && hostWs.readyState === WebSocket.OPEN) {
                hostSuppressReconnect = true;
                hostWs.addEventListener('close', restart, { once: true });
                hostWs.send(JSON.stringify({ type: 'terminate' }));
                hostWs.close();
            } else if (hostRoomId && hostSessionId) {
                // Host is disconnected — open one-shot connection to terminate
                try {
                    const savedRoomId = hostRoomId;
                    const savedSessionId = hostSessionId;
                    const tempWs = new WebSocket(WS_URL);
                    tempWs.addEventListener('open', () => {
                        tempWs.send(
                            JSON.stringify({
                                type: 'reconnect_host',
                                roomId: savedRoomId,
                                sessionId: savedSessionId,
                            })
                        );
                    });
                    tempWs.addEventListener(
                        'message',
                        () => {
                            tempWs.send(JSON.stringify({ type: 'terminate' }));
                            tempWs.close();
                        },
                        { once: true }
                    );
                    tempWs.addEventListener('error', () => tempWs.close());
                    tempWs.addEventListener('close', restart, { once: true });
                } catch {
                    // Server's 5-minute timeout will handle cleanup
                    restart();
                }
            } else {
                restart();
            }
        });

        // Clean up on window unload
        if (hostBeforeUnloadHandler) {
            window.removeEventListener('beforeunload', hostBeforeUnloadHandler);
        }
        hostBeforeUnloadHandler = () => {
            if (hostWs) hostWs.close();
        };
        window.addEventListener('beforeunload', hostBeforeUnloadHandler);

        // Event listener for opening the QR code modal
        const openQrModal = () => {
            if (qrModalOverlay && largeQrcodeContainer && hostRoomId) {
                qrModalOverlay.classList.remove('hidden');
                largeQrcodeContainer.innerHTML = ''; // Clear previous QR
                // QRCode renders into the container as a side effect of construction.
                // eslint-disable-next-line sonarjs/constructor-for-side-effects
                new QRCode(largeQrcodeContainer, {
                    text: joinLinkElement.href,
                    // Rendered large and scaled down by CSS, so it stays crisp
                    // on a projector.
                    width: 600,
                    height: 600,
                    colorDark: '#000000',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.H,
                });
                modalRoomIdSpan.textContent = quizState.roomId;
                document.querySelector('#qr-modal-close')?.focus();
            }
        };
        globalThis.addEventListener('resize', () => {
            if (!hostQuestionDisplay.classList.contains('hidden')) fitStage(hostQuestionDisplay);
        });
        qrcodeElement.addEventListener('click', openQrModal);
        qrcodeElement.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQrModal();
            }
        });

        isHostInitialized = true;
    }

    renderQuestionsList();
    refreshPlayerDisplay();

    // Which screen to show on (re-)entry: the running question if there is one,
    // else the waiting room of an open room, else the preparation.
    const runningQuestion = quizState.shuffledQuestions[quizState.currentQuestionIndex];
    if (hostRoomId && quizState.isQuestionActive && runningQuestion) {
        displayHostQuestion(runningQuestion);
        answersCount.textContent = quizState.answersReceived.toString();
    } else if (hostRoomId) {
        openWaitingRoom();
    } else {
        showScreen(hostSetup);
    }

    // Auto-reconnect host if called with reconnectInfo (page reload scenario)
    if (reconnectInfo && reconnectInfo.roomId && reconnectInfo.sessionId) {
        initHostReconnection(reconnectInfo);
    }

    /**
     * Renders the list of added questions in the host setup view.
     */
    function renderQuestionsList() {
        // Reconciles + (re)renders the category filter for the current pool.
        renderCategoryFilter();
        questionsContainer.innerHTML = '';
        const count = quizState.questions.length;
        // The list is collapsed by default (16 imported questions made the
        // setup page ~6000px tall on a phone); its summary carries the count.
        const summary = document.querySelector('#questions-list-summary');
        if (summary) {
            const noun = count === 1 ? 'Frage' : 'Fragen';
            summary.textContent = count === 0 ? 'Fragen ansehen' : `${count} ${noun} ansehen`;
        }
        document.querySelector('#questions-list')?.classList.toggle('hidden', count === 0);
        document.querySelector('#setup-start-hint')?.classList.toggle('hidden', count > 0);
        if (count === 0) {
            startQuizBtn.classList.add('hidden');
            return;
        }

        for (const [index, q] of quizState.questions.entries()) {
            const item = document.createElement('div');
            item.className = 'question-item';
            const optionsHtml = answerListHtml(q);
            item.innerHTML = `
                        <div class="question-item-head">
                            <p class="question-item-text">${index + 1}. ${sanitizeHTML(q.question)}</p>
                            <button type="button" class="remove-question" data-index="${index}"
                                aria-label="Frage ${index + 1} entfernen" title="Frage entfernen"></button>
                        </div>
                        <ol class="question-item-options">${optionsHtml}</ol>
                    `;
            item.querySelector('.remove-question').append(globalThis.symbols.icon('trash', 20));
            for (const right of item.querySelectorAll('.is-correct')) {
                right.append(globalThis.symbols.icon('check', 18, 3));
            }
            questionsContainer.append(item);
        }

        for (const button of document.querySelectorAll('.remove-question')) {
            button.addEventListener('click', (e) => {
                const index = Number.parseInt(e.currentTarget.dataset.index);
                quizState.questions.splice(index, 1);
                renderQuestionsList();
                // Removing the last card of a category drops it from the pool;
                // keep the lobby's topic preview in sync.
                sendCategoriesToServer();
            });
        }

        startQuizBtn.classList.remove('hidden');
    }

    // --- Category filter (post-import) ---
    // Sentinel key for cards carrying no category labels, so manually-added or
    // untagged questions can still be explicitly included/excluded.
    const UNCATEGORIZED_KEY = '__uncategorized__';

    /**
     * Tallies how many cards fall under each category label, plus the count of
     * cards with no category at all. A card listing multiple categories counts
     * once toward each of them.
     * @returns {{counts: Map<string, number>, uncategorized: number}}
     */
    function computeCategoryStats() {
        const counts = new Map();
        let uncategorized = 0;
        for (const q of quizState.questions || []) {
            const raw = Array.isArray(q.categories) ? q.categories : [];
            const seen = new Set();
            for (const c of raw) {
                if (typeof c !== 'string') continue;
                const cleaned = c.trim();
                if (!cleaned || seen.has(cleaned)) continue;
                seen.add(cleaned);
                counts.set(cleaned, (counts.get(cleaned) || 0) + 1);
            }
            if (seen.size === 0) uncategorized++;
        }
        return { counts, uncategorized };
    }

    /**
     * Reconciles the selected-category set against the current question pool:
     * brand-new labels default to selected, vanished labels are dropped, and
     * the host's existing choices are preserved. Returns the stats so the
     * caller can render without recomputing.
     * @returns {{counts: Map<string, number>, uncategorized: number, allKeys: Array<string>}}
     */
    function reconcileSelectedCategories() {
        const { counts, uncategorized } = computeCategoryStats();
        const allKeys = [...counts.keys()];
        if (uncategorized > 0) allKeys.push(UNCATEGORIZED_KEY);
        const prevKnown =
            quizState.knownCategories instanceof Set ? quizState.knownCategories : null;
        const sel =
            quizState.selectedCategories instanceof Set ? quizState.selectedCategories : new Set();
        const next = new Set();
        for (const key of allKeys) {
            // Select when: first reconcile, brand-new label, or kept by host.
            if (prevKnown === null || !prevKnown.has(key) || sel.has(key)) next.add(key);
        }
        quizState.selectedCategories = next;
        quizState.knownCategories = new Set(allKeys);
        return { counts, uncategorized, allKeys };
    }

    /**
     * The questions actually used for the quiz after applying the filter. With
     * no category metadata anywhere, every question is returned unchanged.
     * @returns {Array<object>}
     */
    function getActiveQuestions() {
        const known = quizState.knownCategories;
        if (!(known instanceof Set) || known.size === 0) return [...quizState.questions];
        const sel =
            quizState.selectedCategories instanceof Set ? quizState.selectedCategories : known;
        return (quizState.questions || []).filter((q) => {
            const raw = Array.isArray(q.categories) ? q.categories : [];
            const cats = raw.map((c) => (typeof c === 'string' ? c.trim() : '')).filter(Boolean);
            if (cats.length === 0) return sel.has(UNCATEGORIZED_KEY);
            return cats.some((c) => sel.has(c));
        });
    }

    /**
     * Flips one category on/off, then re-renders + syncs the lobby preview.
     * @param key
     */
    function toggleCategory(key) {
        const sel =
            quizState.selectedCategories instanceof Set ? quizState.selectedCategories : new Set();
        if (sel.has(key)) sel.delete(key);
        else sel.add(key);
        quizState.selectedCategories = sel;
        renderCategoryFilter();
        sendCategoriesToServer();
    }

    /** Selects all categories when any are off, otherwise clears them all. */
    function toggleAllCategories() {
        const known =
            quizState.knownCategories instanceof Set ? quizState.knownCategories : new Set();
        const sel =
            quizState.selectedCategories instanceof Set ? quizState.selectedCategories : new Set();
        const allSelected = known.size > 0 && [...known].every((k) => sel.has(k));
        quizState.selectedCategories = allSelected ? new Set() : new Set(known);
        renderCategoryFilter();
        sendCategoriesToServer();
    }

    /** Updates the "N von M Kategorien · K Fragen" line + toggle-all label. */
    function updateCategoryFilterSummary() {
        const summaryEl = document.querySelector('#category-filter-summary');
        const toggleAllBtn = document.querySelector('#category-filter-toggle-all');
        const known =
            quizState.knownCategories instanceof Set ? quizState.knownCategories : new Set();
        const sel =
            quizState.selectedCategories instanceof Set ? quizState.selectedCategories : new Set();
        const totalCats = known.size;
        const selectedCats = [...known].filter((k) => sel.has(k)).length;
        const activeCount = getActiveQuestions().length;
        if (summaryEl) {
            summaryEl.textContent = `${activeCount} ${activeCount === 1 ? 'Frage' : 'Fragen'} ausgewählt`;
        }
        if (toggleAllBtn) {
            const allSelected = totalCats > 0 && selectedCats === totalCats;
            toggleAllBtn.textContent = allSelected ? 'Alle abwählen' : 'Alle auswählen';
        }
    }

    /**
     * Renders the category filter chips below the import box. Hidden whenever
     * there's nothing meaningful to choose between (fewer than 2 category keys).
     */
    function renderCategoryFilter() {
        const containerEl = document.querySelector('#category-filter');
        const listEl = document.querySelector('#category-filter-list');
        if (!containerEl || !listEl) return;
        const { counts, uncategorized, allKeys } = reconcileSelectedCategories();
        if (allKeys.length < 2) {
            containerEl.classList.add('hidden');
            listEl.innerHTML = '';
            return;
        }
        containerEl.classList.remove('hidden');
        const sel = quizState.selectedCategories;
        listEl.innerHTML = '';

        const makeChip = (key, label, count) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'category-chip';
            const active = sel.has(key);
            chip.classList.toggle('selected', active);
            chip.setAttribute('aria-pressed', active ? 'true' : 'false');
            const labelSpan = document.createElement('span');
            labelSpan.className = 'category-chip-label';
            labelSpan.textContent = label;
            const countSpan = make('span', 'category-chip-count', String(count));
            chip.append(globalThis.symbols.icon('check', 16, 3.4), labelSpan, countSpan);
            chip.addEventListener('click', () => toggleCategory(key));
            return chip;
        };

        for (const [cat, count] of counts) listEl.append(makeChip(cat, cat, count));
        if (uncategorized > 0) {
            listEl.append(makeChip(UNCATEGORIZED_KEY, 'Ohne Thema', uncategorized));
        }
        updateCategoryFilterSummary();
    }

    /**
     * Central handler for all host-side WebSocket messages.
     * Shared between initHostConnection, initHostReconnection, and reconnectHostWs.
     * @param msg
     */
    function handleHostMessage(msg) {
        switch (msg.type) {
            case 'room_created': {
                hostRoomId = msg.roomId;
                hostSessionId = msg.sessionId;
                hostWsReconnectAttempts = 0;
                quizState.roomId = msg.roomId.slice(0, 2) + ' ' + msg.roomId.slice(2, 4);
                saveActiveSession('host', hostRoomId, hostSessionId);
                openWaitingRoom();
                break;
            }

            case 'host_reconnected': {
                logger.log('Host reconnected, restoring player state');
                hostWsReconnectAttempts = 0;
                if (msg.players) {
                    for (const p of msg.players) {
                        const existing = quizState.players[p.sessionId];
                        // Restore answers submitted during the host's outage.
                        // The server bundles hasAnswered/currentAnswer in the
                        // host_reconnected payload (no per-player_answered
                        // replay), so without picking them up here the
                        // allConnectedAnswered auto-end check would stall on
                        // phantom-unanswered players. The snapshot has no
                        // elapsedMs, so the restored answerTime stays null
                        // — calculateScores treats null as max elapsed, i.e.
                        // correctness points without a speed bonus.
                        const restoreAnswer =
                            quizState.isQuestionActive &&
                            !!p.hasAnswered &&
                            Array.isArray(p.currentAnswer);
                        if (existing) {
                            existing.isConnected = p.isConnected;
                            existing.score = p.score;
                            if (p.avatar) existing.avatar = p.avatar;
                            if (restoreAnswer && !existing.hasAnswered) {
                                existing.hasAnswered = true;
                                existing.currentAnswer = [...p.currentAnswer];
                                quizState.answersReceived++;
                            }
                        } else {
                            quizState.players[p.sessionId] = {
                                id: p.sessionId,
                                name: p.name,
                                avatar: p.avatar || '',
                                score: p.score,
                                currentAnswer: restoreAnswer ? [...p.currentAnswer] : [],
                                answerTime: null,
                                isConnected: p.isConnected,
                                hasAnswered: restoreAnswer,
                            };
                            if (restoreAnswer) quizState.answersReceived++;
                        }
                    }
                }
                if (msg.musicTally) hostMusicVoteTally = msg.musicTally;
                hostMusicLocked = !!msg.musicLocked;
                if (msg.musicWinner) {
                    hostMusicWinner = msg.musicWinner;
                    if (hostMusicLocked && hostMusicEngine) {
                        hostMusicEngine.setTheme(hostMusicWinner);
                    }
                }
                renderHostMusicStatus();
                // Push categories again in case server lost them (e.g. restored room).
                sendCategoriesToServer();
                refreshPlayerDisplay();
                // Reflect any answers we just restored in the live counter,
                // and check whether they now satisfy the auto-end condition.
                if (quizState.isQuestionActive) {
                    answersCount.textContent = quizState.answersReceived.toString();
                    if (allConnectedAnswered()) endQuestion();
                }
                // Questions aren't server-persisted: a page reload wipes the
                // host's local `quizState.questions`/`shuffledQuestions`. The
                // room (and player list) survive, but "Fragen starten" would
                // immediately jump to the empty-final-results screen. Route
                // the host back to the upload view so they can re-add their
                // questions before kicking the quiz off.
                if (
                    !quizState.isQuestionActive &&
                    quizState.shuffledQuestions.length === 0 &&
                    quizState.questions.length === 0
                ) {
                    showMessage(
                        'Beim Neuladen sind die Fragen verloren gegangen. Bitte wähle das Deck noch einmal.',
                        'info'
                    );
                    showScreen(hostSetup);
                }
                // Results computed while we were offline go out first, so
                // players leave the previous question's screen.
                if (hostPendingResults && hostWs && hostWs.readyState === WebSocket.OPEN) {
                    hostWs.send(JSON.stringify(hostPendingResults));
                    hostPendingResults = null;
                }
                // Do NOT restart the active question on reconnect: the host's
                // local state (timer, options) is intact, and re-calling
                // startQuestion would replay the new_question stinger and reset
                // the timer for everyone. Only when the server never saw the
                // question (it failed to send) or forgot it (restored room) is
                // it re-sent — with the time that is actually left.
                if (quizState.isQuestionActive && (msg.isRestored || hostPendingQuestion)) {
                    logger.log('Re-sending the running question after reconnect');
                    resendActiveQuestion(msg.isRestored === true);
                }
                hostPendingQuestion = null;
                break;
            }

            case 'player_renamed': {
                const renamed = quizState.players[msg.sessionId];
                if (renamed && typeof msg.name === 'string') {
                    renamed.name = sanitizePlayerName(msg.name) || renamed.name;
                    refreshPlayerDisplay();
                }
                break;
            }

            case 'server_restarting': {
                showMessage('Server startet neu – Verbindung wird wiederhergestellt …', 'info');
                break;
            }

            case 'player_joined': {
                const joinedName =
                    sanitizePlayerName(msg.name) || `Spieler ${msg.sessionId.slice(0, 4)}`;
                // Server seeds a late-joiner's score with the average of
                // existing players' scores so they have a credible shot at
                // winning. Use that value here — falling back to 0 keeps the
                // old behaviour for an old server that doesn't send `score`.
                const seededScore =
                    typeof msg.score === 'number' && Number.isFinite(msg.score) && msg.score >= 0
                        ? msg.score
                        : 0;
                quizState.players[msg.sessionId] = {
                    id: msg.sessionId,
                    name: joinedName,
                    avatar: typeof msg.avatar === 'string' ? msg.avatar : '',
                    score: seededScore,
                    currentAnswer: [],
                    answerTime: null,
                    isConnected: true,
                };
                refreshPlayerDisplay();
                // Late joiners need the current category list pushed to them
                // via the server (which has it cached). Nothing to do here.
                break;
            }

            case 'player_avatar': {
                if (quizState.players[msg.sessionId]) {
                    quizState.players[msg.sessionId].avatar =
                        typeof msg.avatar === 'string' ? msg.avatar : '';
                    refreshPlayerDisplay();
                }
                break;
            }

            case 'music_vote_update': {
                if (msg.tally) hostMusicVoteTally = msg.tally;
                hostMusicLocked = !!msg.locked;
                if (msg.winner) hostMusicWinner = msg.winner;
                renderHostMusicStatus();
                if (hostMusicLocked && hostMusicEngine) {
                    const prevTrack = hostMusicEngine.getCurrentTrack();
                    hostMusicEngine.setTheme(hostMusicWinner || 'none');
                    if (prevTrack && hostMusicWinner && hostMusicWinner !== 'none') {
                        hostMusicEngine.playLoop(prevTrack);
                    }
                }
                if (hostMusicLocked) {
                    settleHostMusicLock();
                    renderHostLobbyMusicOptions();
                }
                break;
            }

            case 'player_left': {
                if (quizState.players[msg.sessionId]) {
                    quizState.players[msg.sessionId].isConnected = false;
                    refreshPlayerDisplay();
                    if (quizState.isQuestionActive) {
                        // Schedule a grace window so a page-reloading player
                        // has time to rejoin before the round closes — both
                        // when this disconnect made allConnectedAnswered true
                        // and when a *later* answer would otherwise trigger
                        // endQuestion (handlePlayerAnswer respects the timer).
                        scheduleDisconnectGraceEnd();
                    }
                }
                break;
            }

            case 'player_reconnected': {
                // Any reconnect cancels a pending grace-period auto-end.
                if (hostDisconnectGraceTimeout) {
                    clearTimeout(hostDisconnectGraceTimeout);
                    hostDisconnectGraceTimeout = null;
                }
                const reconnectedName =
                    sanitizePlayerName(msg.name) || `Spieler ${msg.sessionId.slice(0, 4)}`;
                const reconnectedAvatar = typeof msg.avatar === 'string' ? msg.avatar : '';
                if (quizState.players[msg.sessionId]) {
                    quizState.players[msg.sessionId].isConnected = true;
                    quizState.players[msg.sessionId].score = msg.score;
                    quizState.players[msg.sessionId].name = reconnectedName;
                    if (reconnectedAvatar) {
                        quizState.players[msg.sessionId].avatar = reconnectedAvatar;
                    }
                } else {
                    quizState.players[msg.sessionId] = {
                        id: msg.sessionId,
                        name: reconnectedName,
                        avatar: reconnectedAvatar,
                        score: msg.score,
                        currentAnswer: [],
                        answerTime: null,
                        isConnected: true,
                    };
                }
                refreshPlayerDisplay();
                break;
            }

            case 'player_answered': {
                handlePlayerAnswer(msg);
                break;
            }

            case 'quiz_terminated': {
                // Server-side termination (SIGTERM during fly.io redeploy, or
                // a stale-room expiry that the host happens to still be
                // attached to). Without this case the host UI would sit on a
                // stale room while the auto-reconnect loop burns through its
                // budget against a server that's gone.
                showMessage('Sitzung wurde beendet.', 'info');
                hostSuppressReconnect = true;
                clearActiveSession();
                if (hostMusicEngine) hostMusicEngine.stop();
                if (hostTimerInterval) {
                    clearInterval(hostTimerInterval);
                    hostTimerInterval = null;
                }
                if (hostEndQuestionTimeout) {
                    clearTimeout(hostEndQuestionTimeout);
                    hostEndQuestionTimeout = null;
                }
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
                hostGlobalQuizState = null;
                hostPendingQuestion = null;
                hostPendingResults = null;
                isHostInitialized = false;
                document.querySelector('#role-selection').classList.remove('hidden');
                showView('role-selection');
                break;
            }

            case 'error': {
                showMessage(msg.message, 'error');
                break;
            }
        }
    }

    /**
     * Wire a freshly opened host socket: heartbeat, per-socket liveness,
     * stale-socket guards and the reconnect-on-close path. Shared by the
     * initial connect, the post-reload reconnect and the auto-reconnect.
     * @param {WebSocket} ws
     * @param {(msg: object) => boolean} [preHandler] - sees each message
     *   first; returns true when it fully handled it.
     */
    function attachHostSocket(ws, preHandler) {
        hostWs = ws;
        hostHeartbeat = stopHeartbeat(hostHeartbeat);
        hostHeartbeat = startHeartbeat(ws);

        ws.addEventListener('message', (event) => {
            // Credit liveness to the socket that received the frame, and ignore
            // anything still trickling in on a socket we already replaced.
            markAlive(ws);
            if (ws !== hostWs) return;
            let msg;
            try {
                msg = JSON.parse(event.data);
            } catch {
                return;
            }
            if (preHandler && preHandler(msg)) return;
            handleHostMessage(msg);
        });

        ws.addEventListener('close', (event) => {
            // Ignore stale closes from a ws we've already replaced.
            if (ws !== hostWs) return;
            logger.log('Host WebSocket closed');
            hostHeartbeat = stopHeartbeat(hostHeartbeat);
            if (event.code === CLOSE_SESSION_REPLACED) {
                // Another tab/device took over hosting this room; reconnecting
                // would steal it back and forth forever.
                hostSuppressReconnect = true;
                if (hostMusicEngine) hostMusicEngine.stop();
                showMessage('Dieses Quiz wird jetzt in einem anderen Fenster gehostet.', 'info');
                return;
            }
            reconnectHostWs();
        });

        ws.addEventListener('error', (err) => {
            console.error('Host WebSocket error:', err);
        });
    }

    /**
     * Initializes WebSocket connection for the host and creates a room.
     */
    async function initHostConnection() {
        hostWsReconnectAttempts = 0;
        hostSuppressReconnect = false;

        let ws;
        try {
            ws = await connectWithRetry(WS_URL);
        } catch {
            showMessage('Server nicht erreichbar. Bitte versuche es später erneut.', 'error');
            return;
        }

        logger.log('Host WebSocket connected');
        attachHostSocket(ws);
        ws.send(JSON.stringify({ type: 'create_room' }));
    }

    /**
     * Reconnects the host to an existing room after a full page reload.
     * Uses saved session info to restore the connection without re-entering room code.
     * @param {object} info - { roomId, sessionId }
     */
    async function initHostReconnection(info) {
        hostWsReconnectAttempts = 0;
        hostSuppressReconnect = false;
        hostRoomId = info.roomId;
        hostSessionId = info.sessionId;
        quizState.roomId = info.roomId.slice(0, 2) + ' ' + info.roomId.slice(2, 4);

        let ws;
        try {
            ws = await connectWithRetry(WS_URL);
        } catch {
            // Don't clear the session on a transient failure — keep the
            // reconnect button visible so the user can try again. Previously
            // a one-off network blip would strand them on role-selection
            // with no way back.
            showMessage('Server nicht erreichbar. Bitte versuche es erneut.', 'error');
            document.querySelector('#role-selection').classList.remove('hidden');
            showView('role-selection');
            return;
        }

        // Only the reply to our reconnect decides whether the saved session is
        // still usable. Errors later on this socket (e.g. a rate-limit
        // warning) are ordinary in-game errors and must not end the session.
        let handshakeDone = false;
        const abandonSession = (message) => {
            showMessage(message, 'error');
            clearActiveSession();
            hostRoomId = null;
            hostSessionId = null;
            hostHeartbeat = stopHeartbeat(hostHeartbeat);
            hostWs = null;
            ws.close();
            document.querySelector('#role-selection').classList.remove('hidden');
            showView('role-selection');
        };
        attachHostSocket(ws, (msg) => {
            if (handshakeDone) return false;
            if (msg.type === 'room_not_found_try_restore') {
                // Room gone on the server, and after a page reload there is no
                // local quiz state to restore it from.
                handshakeDone = true;
                abandonSession('Der Raum ist abgelaufen. Bitte starte ein neues Quiz.');
                return true;
            }
            if (
                msg.type === 'error' &&
                (msg.code === 'INVALID_SESSION' || msg.code === 'ROOM_NOT_FOUND')
            ) {
                handshakeDone = true;
                abandonSession(msg.message);
                return true;
            }
            if (msg.type === 'host_reconnected') {
                handshakeDone = true;
                openWaitingRoom();
            }
            return false;
        });
        ws.send(
            JSON.stringify({ type: 'reconnect_host', roomId: hostRoomId, sessionId: hostSessionId })
        );
    }

    /**
     * Everything the server needs to stand the room up again after it lost
     * its memory (restart / deploy): players with scores and "already
     * answered" flags, the phase, and the final standings once they exist.
     * An interrupted question is resumed separately (resendActiveQuestion).
     * @returns {object}
     */
    function buildRestorePayload() {
        const state = hostGlobalQuizState;
        const players = state
            ? Object.values(state.players).map((p) => ({
                  id: p.id,
                  name: p.name,
                  avatar: p.avatar || '',
                  score: p.score,
                  ...(p.rank ? { place: { rank: p.rank, up: p.up } } : {}),
                  hasAnswered: state.isQuestionActive && p.hasAnswered === true,
              }))
            : [];
        const serverPhase = state ? state.serverPhase : 'lobby';
        const payload = {
            type: 'restore_room',
            roomId: hostRoomId,
            sessionId: hostSessionId,
            players,
            // A running question comes back via `start_question` + resume.
            phase: serverPhase === 'question' ? 'result' : serverPhase,
            questionIndex: state ? state.currentQuestionIndex : 0,
        };
        if (state && serverPhase === 'final') {
            const q = state.shuffledQuestions[state.currentQuestionIndex];
            payload.team = teamResult();
            payload.correct = q && Array.isArray(q.shuffledCorrect) ? q.shuffledCorrect : [];
            payload.finalRevealed = !!state.finalRevealed;
        }
        return payload;
    }

    /**
     * Single source of truth for host reconnect attempts. Called from every
     * close handler, the visibilitychange handler, and the `online` event.
     * Guards keep concurrent invocations from racing; a failed connect
     * schedules another attempt with backoff instead of giving up.
     */
    reconnectHostWs = async function reconnectHostWs() {
        if (hostReconnecting) return;
        if (hostSuppressReconnect) return;
        if (!hostRoomId || !hostSessionId) return;
        if (hostWs && hostWs.readyState === WebSocket.OPEN) return;
        if (hostWsReconnectAttempts >= HOST_MAX_RECONNECT_ATTEMPTS) {
            showMessage('Verbindung zum Server verloren. Bitte lade die Seite neu.', 'error');
            return;
        }
        hostReconnecting = true;
        hostWsReconnectAttempts++;
        showMessage(
            `Verbindung unterbrochen. Reconnect ${hostWsReconnectAttempts}/${HOST_MAX_RECONNECT_ATTEMPTS}…`,
            'info'
        );
        let ws;
        try {
            ws = await connectWithRetry(WS_URL);
        } catch {
            hostReconnecting = false;
            if (hostSuppressReconnect) return;
            // Schedule another attempt — a flaky uplink can exhaust
            // connectWithRetry's inner ~30 s budget on one outer attempt.
            const delay = reconnectBackoffMs(hostWsReconnectAttempts);
            setTimeout(reconnectHostWs, delay);
            return;
        }
        logger.log('Host WebSocket reconnected');
        // Clear the in-flight guard before sending and before wiring up
        // listeners. If `ws.send` throws or a synchronous close event fires
        // mid-setup, the close handler's reconnectHostWs() call would
        // otherwise early-return on the still-true guard and we'd stall.
        hostReconnecting = false;
        attachHostSocket(ws, (msg) => {
            if (msg.type !== 'room_not_found_try_restore') return false;
            logger.log('Room needs restoration. Sending state...');
            ws.send(JSON.stringify(buildRestorePayload()));
            return true;
        });
        // Counter resets in the 'host_reconnected' / 'room_created' message
        // handler — only after the server actually acknowledges us, so a
        // socket that opens then immediately closes doesn't zero the counter.
        ws.send(
            JSON.stringify({
                type: 'reconnect_host',
                roomId: hostRoomId,
                sessionId: hostSessionId,
            })
        );
    };

    /**
     * Handles a player answer received via WebSocket.
     * @param {object} msg - The answer message from the server.
     */
    function handlePlayerAnswer(msg) {
        const playerId = msg.sessionId;
        if (!quizState.players[playerId] || !quizState.isQuestionActive) return;

        const p = quizState.players[playerId];
        // Gate by explicit flag so a timeout-empty answer can't be followed by
        // a second, non-empty submission from the same player (double-count).
        if (p.hasAnswered) return;
        p.hasAnswered = true;

        quizState.answersReceived++;
        // Use server-measured elapsed time for fair scoring (immune to client clock manipulation)
        const timeTaken =
            typeof msg.elapsedMs === 'number'
                ? msg.elapsedMs / 1000 + (quizState.questionTimeOffsetSec || 0)
                : (Date.now() - hostQuestionStartTime) / 1000;
        p.answerTime = timeTaken;
        p.currentAnswer = msg.answerData;
        answersCount.textContent = quizState.answersReceived.toString();

        if (allConnectedAnswered()) {
            // If a disconnect happened within the grace window, let that
            // timer handle the endQuestion call — the reloading player may
            // be back any moment and we don't want to cut them out of the
            // round just because the rest of the room finished first.
            if (hostDisconnectGraceTimeout) return;
            endQuestion();
        }
    }

    /**
     * Renders the host's music-vote status line below the player list. Shows
     * the live tally before the vote locks; once locked, shows the chosen
     * theme so the host knows what's about to play.
     */
    /** The music of the waiting room; gone once the class has voted. */
    function renderHostLobbyMusicOptions() {
        document.querySelector('.lobby-music').classList.toggle('hidden', hostMusicLocked);
        lobbyMusicSelect.replaceChildren(
            ...[...LOBBY_MUSIC_THEMES, { id: 'none', label: 'Keine' }].map(
                (t) => new Option(t.label, t.id, false, t.id === hostLobbyMusicTheme)
            )
        );
    }

    /**
     * Switches the lobby music theme (host-side only) and persists it. After
     * the music vote locks, this no-ops because in-game music takes over.
     * @param {string} themeId
     */
    function setHostLobbyMusic(themeId) {
        if (hostMusicLocked) return;
        if (themeId !== 'none' && !LOBBY_MUSIC_THEMES.some((t) => t.id === themeId)) return;
        hostLobbyMusicTheme = themeId;
        try {
            localStorage.setItem(LOBBY_HOST_MUSIC_STORAGE_KEY, themeId);
        } catch {
            /* private mode */
        }
        if (hostMusicEngine) {
            hostMusicEngine.setTheme(themeId);
            if (themeId === 'none') hostMusicEngine.stop();
            else hostMusicEngine.playLoop('lobby');
        }
        if (hostWs && hostWs.readyState === WebSocket.OPEN) {
            hostWs.send(JSON.stringify({ type: 'set_lobby_music', theme: themeId }));
        }
        renderHostLobbyMusicOptions();
    }

    /**
     * Called when the host enters the lobby/QR view. Restores the saved theme
     * (or LOBBY_HOST_MUSIC_DEFAULT) and starts the lobby loop.
     */
    function startHostLobbyMusic() {
        if (hostMusicLocked) return;
        let saved = null;
        try {
            saved = localStorage.getItem(LOBBY_HOST_MUSIC_STORAGE_KEY);
        } catch {
            /* private mode */
        }
        if (saved && (saved === 'none' || LOBBY_MUSIC_THEMES.some((t) => t.id === saved))) {
            hostLobbyMusicTheme = saved;
        }
        if (hostMusicEngine) {
            hostMusicEngine.setTheme(hostLobbyMusicTheme);
            if (hostLobbyMusicTheme !== 'none') hostMusicEngine.playLoop('lobby');
        }
        if (hostWs && hostWs.readyState === WebSocket.OPEN) {
            hostWs.send(JSON.stringify({ type: 'set_lobby_music', theme: hostLobbyMusicTheme }));
        }
        renderHostLobbyMusicOptions();
    }

    /**
     * The vote on the game music, every option with its count. The order stays
     * as it is, so nothing jumps while votes come in.
     */
    function renderHostMusicStatus() {
        const el = document.querySelector('#host-music-votes');
        if (!el) return;
        const counts = LOBBY_MUSIC_VOTE_OPTIONS.map((o) => hostMusicVoteTally[o.id] || 0);
        const total = counts.reduce((a, n) => a + n, 0);
        const most = Math.max(...counts);
        const title = make('h2', 'votes-title', 'Musik, noch keine Stimmen');
        if (hostMusicLocked) {
            const label = LOBBY_MUSIC_THEME_LABELS[hostMusicWinner] || 'Keine Musik';
            title.textContent = `Musik: ${label}`;
        } else if (total > 0) {
            title.textContent = `Musik, ${total} ${total === 1 ? 'Stimme' : 'Stimmen'}`;
        }
        const list = make('ul', 'votes');
        for (const [i, option] of LOBBY_MUSIC_VOTE_OPTIONS.entries()) {
            const li = make('li', most > 0 && counts[i] === most ? 'leads' : '');
            const line = document.createElement('span');
            line.append(textSpan(option.label), textSpan(String(counts[i])));
            const bar = document.createElement('i');
            bar.style.setProperty('--share', `${most > 0 ? (counts[i] / most) * 100 : 0}%`);
            li.append(line, bar);
            list.append(li);
        }
        el.replaceChildren(title, list);
    }

    /**
     * Collects the unique category labels across all imported MC questions
     * and pushes them to the server so joining players can see the topic
     * preview. Only the host-selected categories are sent, so the lobby
     * preview matches the filter. Sent every time the pool or filter changes.
     */
    function sendCategoriesToServer() {
        if (!hostWs || hostWs.readyState !== WebSocket.OPEN) return;
        const sel = quizState.selectedCategories;
        const filtering = sel instanceof Set;
        const seen = new Set();
        const ordered = [];
        for (const q of quizState.questions || []) {
            const cats = Array.isArray(q.categories) ? q.categories : [];
            for (const c of cats) {
                if (typeof c !== 'string') continue;
                const cleaned = c.trim();
                if (!cleaned || seen.has(cleaned)) continue;
                // Skip categories the host has filtered out.
                if (filtering && !sel.has(cleaned)) continue;
                seen.add(cleaned);
                ordered.push(cleaned);
            }
        }
        hostWs.send(JSON.stringify({ type: 'set_categories', categories: ordered }));
    }

    /** Show everyone who joined, in the waiting room and as a count. */
    function refreshPlayerDisplay() {
        const allPlayers = getNonHostPlayers();
        const connectedCount = getConnectedNonHostPlayers().length;

        playerCountElement.textContent = connectedCount.toString();
        document.querySelector('#player-count-words').textContent =
            connectedCount === 1 ? 'ist dabei' : 'sind dabei';
        totalPlayers.textContent = connectedCount.toString();

        // Names can only be replaced before the first question.
        const canRename = quizState.serverPhase === 'lobby' && !quizState.isQuestionActive;
        let crowd = 'class';
        if (allPlayers.length > 30) crowd = allPlayers.length > 35 ? 'crowd' : 'many';
        playersList.dataset.crowd = crowd;

        // Only new names slide in: keep the ones already on the board.
        const known = new Map([...playersList.children].map((li) => [li.dataset.id, li]));
        playersList.replaceChildren(
            ...allPlayers.map((p) => {
                const li = known.get(p.id) ?? make('li', 'player-item');
                li.dataset.id = p.id;
                const gone = p.isConnected === false;
                li.classList.toggle('disconnected', gone);
                li.classList.toggle('long-name', p.name.length > 7);
                li.replaceChildren(avatarSpan(p.avatar), make('span', 'player-name', p.name));
                if (gone) li.append(make('span', 'sr-only', '(getrennt)'));
                if (canRename) li.append(renameButton(p));
                return li;
            })
        );

        // Keep the start button visible as long as someone has ever joined
        // this room, even if they're momentarily disconnected (e.g.
        // mid-reload). Otherwise the button vanishes during the brief
        // player_left → player_reconnected window and the host gets stuck
        // unable to click. The click handler still guards against actually
        // starting with 0 connected.
        startQuestionsBtn.classList.toggle('hidden', allPlayers.length === 0);
    }

    /**
     * The whole chip is the button, so a teacher taps the name that has to go
     * and the class sees no extra signs.
     * @param {{id: string, name: string}} player
     * @returns {HTMLButtonElement}
     */
    function renameButton(player) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'player-rename-btn';
        btn.title = 'Namen durch einen Zufallsnamen ersetzen';
        btn.setAttribute(
            'aria-label',
            `Namen von ${player.name} durch einen Zufallsnamen ersetzen`
        );
        btn.addEventListener('click', () => censorPlayerName(player.id));
        return btn;
    }

    /**
     * Replace a player's name with a random one (host censoring, lobby only).
     * The server pushes the new name to the player, who cannot change it back.
     * @param {string} sessionId
     */
    async function censorPlayerName(sessionId) {
        const player = quizState.players[sessionId];
        if (!player) return;
        const ok = await uiConfirm(
            `„${player.name}“ durch einen Zufallsnamen ersetzen?\n\nDer Name kann danach nicht mehr zurückgeändert werden.`,
            { confirmText: 'Ersetzen' }
        );
        if (!ok) return;
        if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
            showMessage('Keine Verbindung zum Server.', 'error');
            return;
        }
        const taken = new Set(getNonHostPlayers().map((p) => p.name));
        hostWs.send(
            JSON.stringify({
                type: 'rename_player',
                sessionId,
                name: generateRandomPlayerName(taken),
            })
        );
    }

    /**
     * Generates and displays a QR code for the given URL.
     * @param {string} url - The URL to encode in the QR code.
     */
    function generateQRCode(url) {
        qrcodeElement.innerHTML = ''; // Clear previous QR code
        if (typeof QRCode === 'undefined') {
            console.error('QR-Code-Bibliothek nicht geladen.');
            qrcodeElement.innerHTML = `<p class="qr-error">QR-Code-Bibliothek nicht geladen. URL: ${sanitizeHTML(url)}</p>`;
            return;
        }
        try {
            new QRCode(qrcodeElement, {
                text: url, // Encode the full URL
                // Drawn at 480px and sized by CSS (up to ~22rem on a projector),
                // so it stays sharp when scaled.
                width: 480,
                height: 480,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.H, // High error correction for complex URLs
            });
        } catch (error) {
            console.error('QR Code generation error:', error);
            qrcodeElement.innerHTML = `<p class="qr-error">Fehler beim Generieren des QR-Codes. URL: ${sanitizeHTML(url)}</p>`;
        }
    }

    /**
     * Updates the join link to include the room code as a URL parameter.
     * @param {string} roomId - The room ID (4-digit alphanumeric code).
     * @returns {string} The full join URL.
     */
    function updateJoinLink(roomId) {
        // Correctly construct the URL by taking the base path and appending the query parameter
        const baseUrl = globalThis.location.origin + globalThis.location.pathname.split('?')[0];
        const joinUrl = `${baseUrl}?host=${roomId}`;
        joinLinkElement.href = joinUrl;
        // Display the short URL for easy typing
        const shortUrl = 'bycs.link/karten';
        joinLinkElement.textContent = shortUrl;

        joinLinkModalElement.href = joinUrl;
        joinLinkModalElement.textContent = shortUrl;

        return joinUrl; // Return the URL for QR code generation
    }

    /** Nothing to click while the next screen is on its way. */
    function hideRoundButtons() {
        for (const btn of [showStandingsBtn, showNextBtn, showLastBtn, showResultsBtn]) {
            btn.classList.add('hidden');
        }
    }

    /**
     * Starts a new question round on the host side.
     */
    async function startQuestion() {
        if (quizState.currentQuestionIndex >= quizState.shuffledQuestions.length) {
            showFinalResults();
            return;
        }

        const currentQuestion = quizState.shuffledQuestions[quizState.currentQuestionIndex];
        quizState.answersReceived = 0;
        quizState.isQuestionActive = true;
        quizState.questionTimeOffsetSec = 0;
        // A grace timer from the prior round must not bleed into this one.
        if (hostDisconnectGraceTimeout) {
            clearTimeout(hostDisconnectGraceTimeout);
            hostDisconnectGraceTimeout = null;
        }

        // Prepare shuffled options and correct indices for this question. A
        // matching card becomes terms + assignments with its pairs as index
        // pairs (see layoutMatching).
        if (Array.isArray(currentQuestion.pairs)) {
            const { options, correct, layout } = layoutMatching(currentQuestion);
            currentQuestion.shuffledOptions = options;
            currentQuestion.shuffledCorrect = correct;
            currentQuestion.liveMatching = layout;
        } else {
            const optionObjects = currentQuestion.options.map((text, index) => ({
                text,
                originalIndex: index,
            }));
            shuffleArray(optionObjects); // Shuffle the options
            currentQuestion.shuffledOptions = optionObjects.map((obj) => obj.text);
            currentQuestion.shuffledCorrect = currentQuestion.correct.map((originalIdx) =>
                optionObjects.findIndex((obj) => obj.originalIndex === originalIdx)
            );
            currentQuestion.liveMatching = null;
        }

        // Reset player answers for the new question in local state
        for (const p of Object.values(quizState.players)) {
            p.currentAnswer = [];
            p.answerTime = null;
            p.hasAnswered = false;
        }

        // Phase 1: raise the topic screen and play the new_question stinger.
        // The question is *not* visible to host or players yet; players still
        // see their last result. These seconds are for everything that is not
        // needed to answer: topic, number, kind of question, double points.
        fillTopicScreen({
            index: quizState.currentQuestionIndex,
            total: roundCount(),
            categories: currentQuestion.categories,
            matching: Array.isArray(currentQuestion.pairs),
            isDouble: isDoublePointsRound,
        });
        raisePhaseVeil();

        // Phase 2: when the stinger ends, the reveal callback fires the
        // simultaneous DOM swap on host + sends start_question to players.
        const reveal = () => {
            displayHostQuestion(currentQuestion);

            // Anchor the timer's wall-clock at the actual reveal moment,
            // not when the stinger started — fair scoring.
            hostQuestionStartTime = Date.now();
            const currentDuration = quizState.questionDurations[quizState.currentQuestionIndex];
            startTimer(currentDuration);

            // Fire the question to players now (server timestamps it for fair
            // timing). They'll see it land at almost exactly the same moment.
            sendQuestionToPlayers(currentQuestion);

            // Lower the veil and animate the question content sliding up.
            lowerPhaseVeil();
            flyInElement(hostQuestionDisplay);
        };

        if (hostMusicEngine) {
            // Engine fires `reveal` at stinger end (or immediately when the
            // theme is "none" / file is empty, padded to MIN_STINGER_HOLD_MS).
            hostMusicEngine.playStinger('new_question', 'question', reveal);
        } else {
            // Engine not initialised — keep the veil tiny then reveal.
            setTimeout(reveal, 250);
        }
    }

    /**
     * The running question: nothing on the board but question, answers, time
     * and the number of answers.
     * @param {object} question - a started question (shuffledOptions set)
     */
    function displayHostQuestion(question) {
        hostQuestionDisplay.dataset.phase = 'question';
        questionCounterEl.textContent = `Frage ${quizState.currentQuestionIndex + 1} von ${roundCount()}`;
        currentQuestionTextEl.textContent = question.question;
        renderQuestionCode(currentQuestionCodeEl, question.code, question.codeLanguage);
        renderHostQuestionBody(question, false);
        answersCount.textContent = '0';
        totalPlayers.textContent = getNonHostPlayerCount().toString();
        hideRoundButtons();
        showScreen(hostQuestionDisplay);
        fitStage(hostQuestionDisplay);
    }

    /**
     * The answer area of the host's question screen: the options (or a
     * matching card's terms and assignments) while the question runs; on
     * reveal also what is correct and how many players chose it.
     * @param {object} question - a started question (shuffledOptions set)
     * @param {boolean} revealed
     */
    function renderHostQuestionBody(question, revealed) {
        const options = question.shuffledOptions || question.options;
        const { liveMatching } = question;
        hostCurrentOptionsEl.classList.toggle('host-matching', Boolean(liveMatching));
        setMatchingColumns(
            hostCurrentOptionsEl,
            options.slice(0, liveMatching?.left ?? 0),
            liveMatching ? options.slice(liveMatching.left) : []
        );
        if (liveMatching) {
            if (revealed) displayHostMatchingResult(question);
            else displayHostMatching(options, liveMatching.left);
        } else if (revealed) {
            displayHostSolution(question);
        } else {
            hostCurrentOptionsEl.replaceChildren(
                ...options.map((option, index) => {
                    const li = document.createElement('li');
                    li.append(letterBadge(index), make('span', 'option-text', option));
                    return li;
                })
            );
        }
    }

    /**
     * A running matching question on the big screen: terms and assignments
     * side by side, as on the phones. Two separate stacks, far apart: a term
     * and an assignment side by side would read as a pair (and the shuffle
     * sometimes makes it one).
     * @param {string[]} options - terms first, then assignments
     * @param {number} leftCount - how many of the options are terms
     */
    function displayHostMatching(options, leftCount) {
        hostCurrentOptionsEl.replaceChildren(
            ...[options.slice(0, leftCount), options.slice(leftCount)].map((texts) => {
                const col = make('li', 'host-match-col');
                col.append(...texts.map((text) => make('span', 'host-match-item', text)));
                return col;
            })
        );
    }

    /**
     * The right pairs, joined, with how many players made each; assignments
     * that belong to no term follow below.
     * @param {object} question
     */
    function displayHostMatchingResult(question) {
        const options = question.shuffledOptions;
        const correct = question.shuffledCorrect;
        const answers = getNonHostPlayers().map((p) => pairKeys(p.currentAnswer));
        const pairedRights = new Set();
        const rows = [];
        for (let i = 0; i + 1 < correct.length; i += 2) {
            const [l, r] = [correct[i], correct[i + 1]];
            pairedRights.add(r);
            const made = answers.filter((keys) => keys.has(`${l}:${r}`)).length;
            const joint = make('i', 'solution-joint');
            const li = make('li', 'right');
            li.append(
                make('span', 'option-text', options[l]),
                joint,
                make('span', 'option-text', options[r]),
                votesBar(made)
            );
            rows.push(li);
        }
        for (let r = question.liveMatching.left; r < options.length; r++) {
            if (pairedRights.has(r)) continue;
            const li = document.createElement('li');
            li.append(make('span', 'option-text', `„${options[r]}“ passt zu keinem Begriff.`));
            rows.push(li);
        }
        hostCurrentOptionsEl.replaceChildren(...rows);
    }

    /**
     * The options with what was right and how many ticked each one. Everyone
     * may tick several, so the counts do not add up to the class.
     * @param {object} question
     */
    function displayHostSolution(question) {
        const options = question.shuffledOptions;
        const right = new Set(question.shuffledCorrect);
        const counts = Array.from({ length: options.length }, () => 0);
        for (const p of getNonHostPlayers()) {
            for (const index of Array.isArray(p.currentAnswer) ? p.currentAnswer : []) {
                if (counts[index] !== undefined) counts[index]++;
            }
        }
        hostCurrentOptionsEl.replaceChildren(
            ...options.map((option, index) => {
                const li = make('li', right.has(index) ? 'right' : '');
                const text = make('span', 'solution-text option-text');
                text.append(textSpan(option));
                if (right.has(index)) {
                    text.append(
                        globalThis.symbols.levelMark(3, 64, 'check'),
                        make('span', 'sr-only', 'richtig')
                    );
                }
                li.append(letterBadge(index), text, votesBar(counts[index]));
                return li;
            })
        );
    }

    /**
     * How many players chose something, as a bar and a number.
     * @param {number} count
     * @returns {HTMLElement}
     */
    function votesBar(count) {
        const bar = document.createElement('i');
        bar.style.setProperty('--share', String((count / Math.max(1, answerers().length)) * 100));
        const el = make('span', 'solution-votes');
        el.append(bar, make('strong', '', String(count)));
        return el;
    }

    /**
     * The `start_question` frame for the current question.
     * @param {object} question - The question object (with shuffled options).
     * @returns {object}
     */
    function buildQuestionPayload(question) {
        return {
            type: 'start_question',
            question: question.question,
            // Only cards with a code snippet carry the field.
            ...(typeof question.code === 'string' && question.code.trim()
                ? { code: question.code }
                : {}),
            ...(typeof question.codeLanguage === 'string' && question.codeLanguage.trim()
                ? { codeLanguage: question.codeLanguage.trim().slice(0, 32) }
                : {}),
            options: question.shuffledOptions,
            // A matching round: which options are terms, how many pairs it
            // needs, and which column's tiles can take several partners.
            ...(question.liveMatching ? { matching: question.liveMatching } : {}),
            ...(Array.isArray(question.categories) ? { categories: question.categories } : {}),
            index: quizState.currentQuestionIndex,
            total: roundCount(),
            duration: quizState.questionDurations[quizState.currentQuestionIndex],
            doublePoints: isDoublePointsRound(quizState.currentQuestionIndex),
        };
    }

    /**
     * Re-send the running question after a reconnect, with only the time
     * that is actually left on the host's clock. `resume` tells a restored
     * server to keep the "already answered" flags it got from restore_room.
     * @param {boolean} resume
     */
    function resendActiveQuestion(resume) {
        const question = quizState.shuffledQuestions[quizState.currentQuestionIndex];
        if (!question || !hostWs || hostWs.readyState !== WebSocket.OPEN) return;
        const totalSec = quizState.questionDurations[quizState.currentQuestionIndex];
        const elapsedSec = hostQuestionStartTime ? (Date.now() - hostQuestionStartTime) / 1000 : 0;
        const remainingSec = totalSec - elapsedSec;
        // The host timer is about to close the round anyway.
        if (remainingSec < 1) return;
        quizState.questionTimeOffsetSec = elapsedSec;
        hostWs.send(
            JSON.stringify({
                ...buildQuestionPayload(question),
                duration: Math.ceil(remainingSec),
                resume,
            })
        );
    }

    /**
     * Sends question data to all connected players via WebSocket server.
     * @param {object} question - The question object to send (contains shuffled options and correct indices).
     */
    async function sendQuestionToPlayers(question) {
        const questionPayload = buildQuestionPayload(question);
        quizState.serverPhase = 'question';
        refreshPlayerDisplay();

        if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
            showMessage(
                'Keine Verbindung zum Server. Frage wird nach Reconnect gesendet.',
                'error'
            );
            hostPendingQuestion = questionPayload;
            return;
        }
        hostPendingQuestion = null;
        hostWs.send(JSON.stringify(questionPayload));
    }

    /**
     * Starts the timer for the current question.
     * @param {number} durationSeconds - The total duration of the timer in seconds.
     */
    function startTimer(durationSeconds) {
        timerBar.style.width = '100%';
        timerSeconds.textContent = String(durationSeconds);
        if (hostTimerInterval) clearInterval(hostTimerInterval);
        if (hostEndQuestionTimeout) {
            clearTimeout(hostEndQuestionTimeout);
            hostEndQuestionTimeout = null;
        }

        const totalDurationMs = durationSeconds * 1000;
        const timerStartTime = Date.now();

        hostTimerInterval = setInterval(() => {
            const elapsed = Date.now() - timerStartTime;
            const remaining = Math.max(0, totalDurationMs - elapsed);
            timerBar.style.width = `${(remaining / totalDurationMs) * 100}%`;
            timerSeconds.textContent = String(Math.ceil(remaining / 1000));

            if (remaining <= 0) {
                // Wait a grace period for client auto-submits to arrive
                clearInterval(hostTimerInterval);
                hostTimerInterval = null;
                hostEndQuestionTimeout = setTimeout(() => {
                    hostEndQuestionTimeout = null;
                    endQuestion();
                }, 2000);
            }
        }, 100); // Update every 100ms
    }

    /**
     * Ends the current question round, calculates scores, and displays results.
     */
    /**
     * Schedule a deferred endQuestion check after a mid-question disconnect.
     * When a player leaves while a question is active and all *remaining*
     * connected players have answered, we used to call endQuestion right
     * away — but a reloading player is briefly disconnected mid-WS-handshake
     * and would lose their seat at this question. The grace timer holds the
     * auto-end so the reloader can rejoin (and either submit or be picked
     * up by the normal question timer). The timer is cancelled by:
     *   - any player_reconnected
     *   - the next endQuestion (manual or timer-driven)
     *   - re-entering this function while a timer is already pending (no-op)
     */
    function scheduleDisconnectGraceEnd() {
        if (hostDisconnectGraceTimeout) return;
        hostDisconnectGraceTimeout = setTimeout(() => {
            hostDisconnectGraceTimeout = null;
            if (quizState.isQuestionActive && allConnectedAnswered()) {
                endQuestion();
            }
        }, DISCONNECT_GRACE_MS);
    }

    async function endQuestion() {
        if (!quizState.isQuestionActive) return;

        if (hostTimerInterval) {
            clearInterval(hostTimerInterval);
            hostTimerInterval = null;
        }
        if (hostEndQuestionTimeout) {
            clearTimeout(hostEndQuestionTimeout);
            hostEndQuestionTimeout = null;
        }
        if (hostDisconnectGraceTimeout) {
            clearTimeout(hostDisconnectGraceTimeout);
            hostDisconnectGraceTimeout = null;
        }

        quizState.isQuestionActive = false;

        // The solution takes the place of the question and stays until the
        // teacher goes on: this is the moment to explain. The button comes
        // with the end of the jingle, so a late tap cannot skip the solution.
        const currentQuestion = quizState.shuffledQuestions[quizState.currentQuestionIndex];
        calculateScores();
        hostQuestionDisplay.dataset.phase = 'solution';
        solutionSummaryEl.textContent = solutionSummary(currentQuestion);
        renderHostQuestionBody(currentQuestion, true);
        fitStage(hostQuestionDisplay);
        await sendResultsToPlayers();

        // After the last question there are no standings: they would give away
        // who wins.
        const goOnBtn = isLastRound() ? showResultsBtn : showStandingsBtn;
        const offerNext = () => {
            goOnBtn.classList.remove('hidden');
            goOnBtn.focus({ preventScroll: true });
        };
        if (hostMusicEngine) hostMusicEngine.playStinger('time_up', 'leaderboard', offerNext);
        else setTimeout(offerNext, 250);
    }

    /**
     * Decides whether a given round awards double points. A round is a
     * double-points round when it is the finale (the deck's last question, or
     * the host-triggered "Letzte Frage") or roughly every Nth question. The
     * finale rule means the *last shown* question always doubles — even when
     * the host ends the quiz early.
     * @param {number} index - Zero-based index of the question.
     * @returns {boolean}
     */
    function isDoublePointsRound(index) {
        const isFinale = index === roundCount() - 1;
        const isEveryNth = (index + 1) % DOUBLE_POINTS_EVERY === 0;
        return isFinale || isEveryNth;
    }

    /**
     * How many questions this game has: fewer than loaded once the teacher
     * has called the last one.
     * @returns {number}
     */
    function roundCount() {
        return quizState.endRequested
            ? quizState.currentQuestionIndex + 1
            : quizState.shuffledQuestions.length;
    }

    /** @returns {boolean} whether the current question is the last one */
    function isLastRound() {
        return quizState.currentQuestionIndex >= roundCount() - 1;
    }

    /**
     * Calculates scores for the current question based on correctness and time taken.
     */
    function calculateScores() {
        const currentQ = quizState.shuffledQuestions[quizState.currentQuestionIndex]; // Use shuffled questions
        const totalQuestionTime = quizState.questionDurations[quizState.currentQuestionIndex];
        const numQuestions = quizState.shuffledQuestions.length;

        const basePointsFirst = 100;
        const basePointsLast = 300;
        let currentQuestionBasePoints = basePointsFirst;

        if (numQuestions > 1) {
            const pointsIncreasePerQuestion =
                (basePointsLast - basePointsFirst) / (numQuestions - 1);
            currentQuestionBasePoints =
                basePointsFirst + quizState.currentQuestionIndex * pointsIncreasePerQuestion;
        }

        // Double-points rounds (finale + every Nth question) multiply the whole
        // award — progressive base *and* the speed bonus — so the stakes climb.
        const pointsMultiplier = isDoublePointsRound(quizState.currentQuestionIndex)
            ? DOUBLE_POINTS_MULTIPLIER
            : 1;

        for (const p of getNonHostPlayers()) {
            p.share = 0;
            if (p.currentAnswer && p.currentAnswer.length > 0) {
                // Share of the points: neither ticking extra options nor
                // linking everything to everything pays off.
                const adjustedRatio = currentQ.liveMatching
                    ? matchingScoreRatio(currentQ.shuffledCorrect, p.currentAnswer)
                    : mcScoreRatio(currentQ.shuffledCorrect, p.currentAnswer);
                p.share = adjustedRatio;

                if (adjustedRatio > 0) {
                    let timeTaken = p.answerTime === null ? totalQuestionTime : p.answerTime;
                    // Clamp timeTaken to avoid negative or excessive values
                    timeTaken = Math.max(0, Math.min(timeTaken, totalQuestionTime));

                    const timeRemaining = Math.max(0, totalQuestionTime - timeTaken);
                    const timeBonus =
                        (timeRemaining / totalQuestionTime) * (currentQuestionBasePoints * 0.5);

                    p.score +=
                        pointsMultiplier * adjustedRatio * (currentQuestionBasePoints + timeBonus);
                }
            }
        }

        const players = answerers();
        quizState.rounds.push({
            categories: (Array.isArray(currentQ.categories) ? currentQ.categories : [])
                .filter((c) => typeof c === 'string' && c.trim())
                .map((c) => c.trim()),
            sum: players.reduce((sum, p) => sum + p.share, 0),
            count: players.length,
        });
        updatePlaces();
    }

    /** @returns {{percent: number, goal: number|null}} */
    function teamResult() {
        const { percent, shown } = quizState.classGoal;
        return { percent: percentOf(quizState.rounds), goal: shown ? percent : null };
    }

    /**
     * What the class got right per topic, best first.
     * @returns {Array<{name: string, percent: number}>}
     */
    function topicResults() {
        const topics = new Set(quizState.rounds.flatMap((r) => r.categories));
        return [...topics]
            .map((name) => ({
                name,
                percent: percentOf(quizState.rounds.filter((r) => r.categories.includes(name))),
            }))
            .toSorted((a, b) => b.percent - a.percent);
    }

    /**
     * Sends results of the current question to all players via WebSocket server.
     */
    async function sendResultsToPlayers() {
        const currentQ = quizState.shuffledQuestions[quizState.currentQuestionIndex];
        const isFinalQ = isLastRound();

        // Scores let the server restore a player on reconnect; the place goes
        // to that player only. Names and points of others never reach a phone.
        const playerScores = {};
        const playerPlaces = {};
        for (const p of getNonHostPlayers()) {
            playerScores[p.id] = p.score;
            playerPlaces[p.id] = { rank: p.rank, up: p.up };
        }

        const resultsPayload = {
            type: 'send_results',
            correct: currentQ.shuffledCorrect,
            isFinal: isFinalQ,
            playerScores,
            playerPlaces,
            team: teamResult(),
        };
        quizState.serverPhase = isFinalQ ? 'final' : 'result';
        if (!hostWs || hostWs.readyState !== WebSocket.OPEN) {
            // Delivered on reconnect; otherwise players would sit on the
            // question screen until the next round.
            hostPendingResults = resultsPayload;
            return;
        }
        hostWs.send(JSON.stringify(resultsPayload));
    }

    /**
     * Between two questions: the class result first, then the greatest jump,
     * and only the five in front. Everyone else finds their place on their
     * own phone.
     */
    function displayCurrentScoreboard() {
        const { percent, goal } = teamResult();
        fillClassResult(document.querySelector('#class-result'), percent, goal);
        const left = roundCount() - quizState.currentQuestionIndex - 1;
        document.querySelector('#questions-left').textContent =
            left === 1 ? 'Noch 1 Frage' : `Noch ${left} Fragen`;
        fillBiggestJump();
        scoreboardListEl.replaceChildren(
            ...getLeaderboardData()
                .slice(0, 5)
                .map((p, i) => rankRow(p, i))
        );

        // Finishing early only makes sense while it would skip a question.
        showLastBtn.classList.toggle('hidden', left < 2);
        showNextBtn.classList.remove('hidden');
        showScreen(hostScoreboardEl);
        showNextBtn.focus({ preventScroll: true });
    }

    /** Who moved up most since the last question; hidden when nobody did. */
    function fillBiggestJump() {
        const jumper = getNonHostPlayers().toSorted((a, b) => (b.up || 0) - (a.up || 0))[0];
        const el = document.querySelector('#biggest-jump');
        el.classList.toggle('hidden', !jumper?.up);
        if (!jumper?.up) return;
        const text = document.createElement('div');
        text.append(
            make('h2', '', 'Größter Sprung'),
            make('strong', '', jumper.name),
            textSpan(`${jumper.up} ${jumper.up === 1 ? 'Platz' : 'Plätze'} nach vorn`)
        );
        el.replaceChildren(avatarSpan(jumper.avatar), text);
    }

    /**
     * Displays the final results screen.
     */
    function showFinalResults() {
        // With a single topic the board "Was sitzt schon?" would repeat the
        // class result; the way to a new quiz is then right here.
        const hasTopics = topicResults().length > 1;
        showTopicsBtn.classList.toggle('hidden', !hasTopics);
        if (!hasTopics) showTopicsBtn.after(newQuizBtn);
        displayLeaderboard(true); // animated podium reveal + confetti + applause
        showScreen(hostResults);
        quizState.finalRevealed = true;

        // Show the players their own place in sync with the podium. It was
        // already sent with the last 'result'; this is just the go-ahead.
        if (hostWs && hostWs.readyState === WebSocket.OPEN) {
            hostWs.send(JSON.stringify({ type: 'reveal_final' }));
        }
    }

    /** After the podium: which topics sit, which need another look. */
    function displayTopics() {
        document.querySelector('#topics-total').textContent =
            `Gemeinsam ${teamResult().percent} % richtig`;
        const all = topicResults();
        // Eight fit legibly: the four best and the four weakest.
        const topics = all.length > 8 ? [...all.slice(0, 4), ...all.slice(-4)] : all;
        const list = document.querySelector('#topics-list');
        list.toggleAttribute('data-many', topics.length > 5);
        list.replaceChildren(
            ...topics.map(({ name, percent }) => {
                const level = percentLevel(percent);
                const fill = document.createElement('i');
                fill.style.setProperty('--share', String(percent));
                fill.style.background = `var(--level-${level})`;
                const bar = make('span', 'topic-bar');
                bar.append(fill);
                const li = document.createElement('li');
                li.append(
                    globalThis.symbols.levelMark(level, 76),
                    textSpan(name),
                    bar,
                    make('strong', '', `${percent} %`)
                );
                return li;
            })
        );
        showScreen(hostTopics);
    }

    // Pending reveal timers for the podium, cleared on each render so a fast
    // re-entry (e.g. reconnect) can't fire a stale staggered reveal.
    let podiumRevealTimers = [];

    /**
     * Renders the final standings on the host side as a Kahoot-style podium:
     * the top 3 on pedestals (2nd · 1st · 3rd, tallest in the middle) with the
     * rest of the field listed below.
     * @param {boolean} [animate] - When true, stage the reveal 3rd → 2nd → 1st,
     *   climaxing on the winner with confetti + the `final.opus` ovation. When
     *   false (reconnect into a finished game, or reduced motion), everything
     *   appears at once with no audio/confetti.
     */
    function displayLeaderboard(animate = false) {
        const sortedPlayers = getLeaderboardData();
        leaderboard.replaceChildren();

        for (const t of podiumRevealTimers) clearTimeout(t);
        podiumRevealTimers = [];

        const reduceMotion =
            globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        const staged = animate && !reduceMotion;

        // Equal points, equal place: tied players share pedestal height and
        // number.
        const top3 = sortedPlayers.slice(0, 3);
        const ranks = top3.map((p) => p.rank);
        const winnerAvatar = top3[0]?.avatar || undefined;

        // Podium: 2nd, 1st, 3rd from left to right, so the tallest pedestal
        // stands in the middle. `layout` lists the slots that exist.
        const podium = make('div', 'podium');
        const columns = { 1: 1, 0: 2, 2: 3 };
        const layout = [1, 0, 2].filter((slot) => top3[slot]);
        const placeEls = {};
        for (const slot of layout) {
            const p = top3[slot];
            const place = make('div', 'podium-place');
            place.dataset.rank = String(p.rank);
            place.style.gridColumn = String(columns[slot]);
            if (staged) place.classList.add('podium-pending');
            const avatar = avatarSpan(p.avatar);
            avatar.className = 'podium-avatar';
            place.append(
                avatar,
                make('span', 'podium-name', p.name),
                make('span', 'podium-score', pointsText(p.score)),
                make('div', 'podium-pedestal', String(p.rank))
            );
            podium.append(place);
            placeEls[slot] = place;
        }

        // Beside it only places four and five, and what the class did together.
        const restList = make('div', 'podium-rest');
        if (staged) restList.classList.add('podium-pending');
        const rest = make('ol', 'rank-list');
        rest.append(...sortedPlayers.slice(3, 5).map((p, i) => rankRow(p, i)));
        const classResult = make('section', 'class-result');
        const { percent, goal } = teamResult();
        fillClassResult(classResult, percent, goal);
        restList.append(rest, classResult);
        leaderboard.append(podium, restList);

        if (!staged) return; // static render: all visible, no fx

        // Staged reveal: 3rd → 2nd → 1st (tied places at once), climaxing on the winner with the
        // ovation, then the confetti once the winner has popped in (one show,
        // not two on top of each other), then — after the cannons have peaked —
        // places four and five and the class result.
        const schedule = (fn, delay) => podiumRevealTimers.push(setTimeout(fn, delay));
        const BASE = 250;
        const STEP = 700;
        const WINNER_POP_MS = 620; // quiz.css: rise
        const CANNON_PEAK_MS = 1000;
        // One step per place, lowest first; tied players step up together.
        const revealRanks = [...new Set(layout.map((slot) => ranks[slot]))].toSorted(
            (a, b) => b - a
        );
        let winnerDelay = BASE;
        for (const [i, rank] of revealRanks.entries()) {
            const delay = BASE + i * STEP;
            if (rank === 1) winnerDelay = delay;
            const slots = layout.filter((slot) => ranks[slot] === rank);
            schedule(() => {
                for (const slot of slots) revealPodiumElement(placeEls[slot]);
                // Applause on every podium step — a fresh burst from the
                // universal `audio/final.opus` (theme-agnostic ovation) timed to
                // each reveal of 3rd → 2nd → 1st. Re-firing restarts the clip,
                // so each place gets its own clap, building to the winner.
                if (hostMusicEngine) hostMusicEngine.playStinger('final');
            }, delay);
        }
        // Confetti stays on the winner alone, for the climax.
        const confettiAt = winnerDelay + WINNER_POP_MS;
        schedule(() => triggerConfetti(winnerAvatar, 'grand'), confettiAt);
        schedule(() => revealPodiumElement(restList), confettiAt + CANNON_PEAK_MS);
    }
}

// --- Player State & Initialization Flag ---
let playerWs = null;
let playerRoomId = null;
let playerCurrentId = null;
let isPlayerInitialized = false;
let playerTimerInterval = null;
let playerCurrentQuestionOptions = [];
// Layout of the current question when it is a matching round (see
// matchingLayoutOf), else null.
let playerCurrentMatching = null;
let selectedAnswers = [];
let playerHasSubmitted = false;
let playerWasAutoSubmitted = false;
let playerScore = 0;
// The running question: number, topics, whether it counts double.
let playerCurrentRound = { index: 0, total: 1, topics: [], doublePoints: false };
// The own result per question, for "3 von 4 richtig" and the topics at the end.
let playerHistory = [];
// Final standings the player has received but is deliberately NOT showing yet,
// so the leaderboard can't spoil the host's podium reveal. Held until the host
// broadcasts `reveal_final` (or replayed already-revealed on reconnect).
let pendingFinalResultData = null;
// Lobby-only state (cosmetic; resets on a fresh join):
let playerAvatarBase = LOBBY_AVATAR_BASE_DEFAULT;
let playerAvatarAccessory = null; // null = bare base
let playerAvatar = composeAvatar(playerAvatarBase, playerAvatarAccessory);
let playerVote = null; // theme id ('arcade' | 'cinematic' | 'modern_minimal' | 'classical' | 'lofi' | 'none') or null
let playerLobbyMusicLocked = false;
let playerLobbyMusicWinner = null;
let playerLobbyHostMusic = 'modern_minimal'; // host's currently-playing lobby theme
let playerLobbyCategories = [];
let playerLobbyAvatarRendered = false;
let playerCurrentQuestionIndex = -1;
let playerBeforeUnloadHandler = null;
let playerSuppressReconnect = false;
// See hostReconnecting — same purpose for the player WS lifecycle.
let playerReconnecting = false;
let playerHeartbeat = null;
// Assigned inside initPlayerConnection so the visibilitychange handler at the
// module scope can re-trigger the same connection setup (handlers, retry logic).
let playerConnectFn = null;

/**
 * Hard-reset the player WebSocket and start a fresh connect via the
 * closure-internal connectPlayerWs. Called from visibilitychange and the
 * `online` event. The brief suppress flag flip prevents the old ws's close
 * event (which fires asynchronously) from triggering its own reconnect on
 * top of the one we're about to start ourselves — the stale-close guard
 * inside connectPlayerWs handles the same case as belt-and-suspenders.
 */
function reconnectPlayerWs() {
    if (playerWs) {
        playerSuppressReconnect = true;
        playerWs.close();
        playerWs = null;
        playerHeartbeat = stopHeartbeat(playerHeartbeat);
    }
    // Always clear the suppress flag — leaving it `true` when there is no
    // connect function to call (e.g. visibility/online fires before
    // initPlayerConnection has run, or after a hard reset) would silently
    // block every future reconnect attempt.
    playerSuppressReconnect = false;
    if (playerConnectFn) {
        playerConnectFn();
    }
}

// --- Player Persistence Helpers ---
/**
 * Gets the localStorage key for storing player ID for a specific room.
 * @param {string} roomId - The room ID.
 * @returns {string} The localStorage key.
 */
function getPlayerStorageKey(roomId) {
    return `quiz_player_${roomId}`;
}

/**
 * Log player-side WebSocket errors. Module-scope so the inline `addEventListener`
 * callback inside connectPlayerWs doesn't push nesting past 4 levels.
 * @param {Event} err
 */
function onPlayerWsError(err) {
    console.error('Player WebSocket error:', err);
}

/**
 * Saves player session data to localStorage.
 * @param {string} roomId - The room ID.
 * @param {string} playerId - The player's unique ID.
 * @param {string} playerName - The player's name.
 */
function savePlayerSession(roomId, playerId, playerName) {
    const sessionData = {
        playerId: playerId,
        playerName: playerName,
        timestamp: Date.now(),
    };
    localStorage.setItem(getPlayerStorageKey(roomId), JSON.stringify(sessionData));
}

/**
 * Retrieves player session data from localStorage.
 * @param {string} roomId - The room ID.
 * @returns {object | null} The session data or null if not found/expired.
 */
function getPlayerSession(roomId) {
    const key = getPlayerStorageKey(roomId);
    const data = localStorage.getItem(key);
    if (!data) return null;

    try {
        const sessionData = JSON.parse(data);
        const SESSION_EXPIRY_MS = 24 * 60 * 60 * 1000;
        if (Date.now() - sessionData.timestamp > SESSION_EXPIRY_MS) {
            localStorage.removeItem(key);
            return null;
        }
        return sessionData;
    } catch {
        localStorage.removeItem(key);
        return null;
    }
}

// --- Active Session Helpers (for auto-reconnect on page load) ---
const ACTIVE_SESSION_KEY = 'quiz_active_session';
// One-shot flag (sessionStorage, this tab only): "Neues Quiz hosten" reloads
// the page and the reload opens the host setup directly.
const HOST_RESTART_KEY = 'quiz_host_restart';

/**
 * Saves the active session info so the user can auto-reconnect after page refresh.
 * @param {string} role - 'host' or 'player'
 * @param {string} roomId - The room ID
 * @param {string} sessionId - The session ID from the server
 * @param {string} [playerName] - Player name (only for player role)
 */
function saveActiveSession(role, roomId, sessionId, playerName) {
    localStorage.setItem(
        ACTIVE_SESSION_KEY,
        JSON.stringify({
            role,
            roomId,
            sessionId,
            playerName: playerName || null,
            timestamp: Date.now(),
        })
    );
}

/**
 * Retrieves the active session info from localStorage.
 * @returns {object | null} Session data or null if not found/expired (2h expiry).
 */
function getActiveSession() {
    const data = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!data) return null;
    try {
        const session = JSON.parse(data);
        if (Date.now() - session.timestamp > 2 * 60 * 60 * 1000) {
            localStorage.removeItem(ACTIVE_SESSION_KEY);
            return null;
        }
        return session;
    } catch {
        localStorage.removeItem(ACTIVE_SESSION_KEY);
        return null;
    }
}

/**
 * Clears the active session info from localStorage.
 */
function clearActiveSession() {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
    // Hide reconnect buttons since session is no longer valid
    const rHost = document.querySelector('#reconnect-host-btn');
    const rPlayer = document.querySelector('#reconnect-player-btn');
    if (rHost) rHost.classList.add('hidden');
    if (rPlayer) rPlayer.classList.add('hidden');
}

const HISTORY_KEY = 'quiz_player_history';

/**
 * The own results of a room, kept for this tab only (a reload must not lose
 * them; nothing of it is sent).
 * @param {string} roomId
 * @param {object[]} rounds
 */
function saveHistory(roomId, rounds) {
    try {
        sessionStorage.setItem(HISTORY_KEY, JSON.stringify({ roomId, rounds }));
    } catch {
        /* private mode */
    }
}

/**
 * @param {string} roomId
 * @returns {Array<{index: number, topics: string[], state: string}>}
 */
function loadHistory(roomId) {
    try {
        const saved = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || 'null');
        if (saved?.roomId === roomId && Array.isArray(saved.rounds)) return saved.rounds;
    } catch {
        /* private mode */
    }
    return [];
}

/**
 * @param {Array<{state: string}>} rounds
 * @returns {number} how many of them were fully right
 */
function fullRounds(rounds) {
    return rounds.filter((r) => r.state === 'full').length;
}

/**
 * @param {Array<{state: string}>} rounds
 * @returns {number} 0–1, partly right ones count half
 */
function successShare(rounds) {
    const part = rounds.filter((r) => r.state === 'part').length;
    return (fullRounds(rounds) + part / 2) / rounds.length;
}

/**
 * Keep the own result of the round, also over a reload of the page.
 * @param {string} state - verdict of displayResult
 */
function rememberRound(state) {
    const kept = { correct: 'full', partial: 'part' };
    const { index, topics } = playerCurrentRound;
    playerHistory = playerHistory.filter((r) => r.index !== index);
    playerHistory.push({ index, topics, state: kept[state] ?? 'open' });
    saveHistory(playerRoomId, playerHistory);
}

const CONFETTI_AVATAR_VARIANTS = [
    'pop',
    'launch',
    'wiggle',
    'bubble',
    'drop',
    'spin',
    'pulse',
    'comet',
    'multibounce',
    'orbit',
];
let lastConfettiAvatarVariant = null;

/**
 * Celebrate: confetti from the shared engine (confetti.js) plus the player's
 * avatar popping up with a random animation.
 * @param {string} [avatarOverride] - Emoji to pop alongside the burst. Defaults
 *   to the local player's avatar; the host podium passes the winner's avatar.
 * @param {'celebrate'|'grand'} [intensity] - cannons for a correct answer, the
 *   full show for the winner.
 */
function triggerConfetti(avatarOverride, intensity = 'celebrate') {
    globalThis.confetti?.[intensity]();
    const confettiContainer = document.querySelector('#confetti-container');
    if (!confettiContainer) return;

    const avatar = avatarOverride ?? playerAvatar;
    if (avatar) {
        const pool = lastConfettiAvatarVariant
            ? CONFETTI_AVATAR_VARIANTS.filter((v) => v !== lastConfettiAvatarVariant)
            : CONFETTI_AVATAR_VARIANTS;
        const variant = pool[Math.floor(Math.random() * pool.length)];
        lastConfettiAvatarVariant = variant;
        const avatarEl = document.createElement('div');
        avatarEl.className = `confetti-avatar confetti-avatar-${variant}`;
        avatarEl.setAttribute('aria-hidden', 'true');
        avatarEl.textContent = avatar;
        confettiContainer.append(avatarEl);
        avatarEl.addEventListener('animationend', () => {
            avatarEl.remove();
        });
    }
}

/**
 * Initializes all features and event listeners for the player role.
 * @param reconnectInfo
 */
function initializePlayerFeatures(reconnectInfo) {
    // logger.log("Initializing Player Features. Initialized flag:", isPlayerInitialized);

    // Cache DOM elements for performance
    const roomCodeInput = document.querySelector('#room-code-input');
    const playerNameInput = document.querySelector('#player-name-input');
    const joinBtn = document.querySelector('#join-btn');
    const joinForm = document.querySelector('#join-form');
    const waitingRoom = document.querySelector('#waiting-room');
    const waitingMessage = document.querySelector('#waiting-message');
    const lobbyWelcomeTitle = document.querySelector('#lobby-welcome-title');
    const lobbyCategoriesEl = document.querySelector('#lobby-categories');
    const lobbyCategoriesListEl = document.querySelector('#lobby-categories-list');
    const lobbyMusicOptionsEl = document.querySelector('#lobby-music-options');
    const lobbyMusicStatusEl = document.querySelector('#lobby-music-status');
    const lobbyAvatarBaseEl = document.querySelector('#lobby-avatar-base');
    const lobbyAvatarBasePickerEl = document.querySelector('#lobby-avatar-base-picker');
    const lobbyAvatarAccessoriesEl = document.querySelector('#lobby-avatar-accessories');
    const playerQuestionView = document.querySelector('#player-question');
    const playerQuestionTextEl = document.querySelector('#player-question-text');
    const playerQuestionCodeEl = document.querySelector('#player-question-code');
    const playerQuestionCounterEl = document.querySelector('#player-question-counter');
    const playerTimerBar = document.querySelector('#player-timer-bar');
    const playerTimerSeconds = document.querySelector('#player-timer-seconds');
    const optionsContainer = document.querySelector('#options-container');
    const submitAnswerBtn = document.querySelector('#submit-answer-btn');
    const playerResultView = document.querySelector('#player-result');
    const resultDisplay = document.querySelector('#result-display');
    const waitingForNext = document.querySelector('#waiting-for-next');
    const playerFinalResultView = document.querySelector('#player-final-result');
    const playAgainBtn = document.querySelector('#play-again-btn');

    /**
     * The player's figure: the jobs in a ring around it, the person below.
     */
    function renderAvatarBuilder() {
        const step = 360 / LOBBY_AVATAR_ACCESSORIES.length;
        lobbyAvatarAccessoriesEl.replaceChildren(
            ...LOBBY_AVATAR_ACCESSORIES.map((acc, i) => {
                const btn = avatarOption(acc, 'avatar-accessory-tile');
                btn.textContent = acc.emoji; // raw glyph, not composed
                btn.title = acc.label;
                btn.setAttribute('aria-label', acc.label);
                btn.style.setProperty('--angle', `${i * step - 90}deg`);
                btn.addEventListener('click', () => selectAccessory(acc.id));
                return btn;
            })
        );
        lobbyAvatarBasePickerEl.replaceChildren(
            ...LOBBY_AVATAR_BASES.map((base) => {
                const btn = avatarOption(base, 'avatar-base-option');
                const figure = textSpan(base.emoji);
                figure.setAttribute('aria-hidden', 'true');
                btn.append(figure, document.createTextNode(base.label));
                btn.addEventListener('click', () => selectBase(base.id));
                return btn;
            })
        );
        playerLobbyAvatarRendered = true;
        showAvatar();
    }

    /**
     * @param {{id: string}} option
     * @param {string} className
     * @returns {HTMLButtonElement}
     */
    function avatarOption(option, className) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.dataset.id = option.id;
        btn.setAttribute('role', 'radio');
        return btn;
    }

    /** Draw the composed figure and mark what it is made of. */
    function showAvatar() {
        lobbyAvatarBaseEl.textContent = composeAvatar(playerAvatarBase, playerAvatarAccessory);
        for (const [box, chosen] of [
            [lobbyAvatarBasePickerEl, playerAvatarBase],
            [lobbyAvatarAccessoriesEl, playerAvatarAccessory],
        ]) {
            for (const btn of box.children) {
                const selected = btn.dataset.id === chosen;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-checked', String(selected));
            }
        }
    }

    /** A new choice: show it with a small hop and tell the class. */
    function changeAvatar() {
        commitAvatar();
        showAvatar();
        flyInElement(lobbyAvatarBaseEl, 'changed');
    }

    /**
     * @param {string} baseId - woman, person or man
     */
    function selectBase(baseId) {
        if (!LOBBY_AVATAR_BASE_SET.has(baseId) || baseId === playerAvatarBase) return;
        playerAvatarBase = baseId;
        changeAvatar();
    }

    /**
     * @param {string|null} accessoryId - a job; the same one again takes it off
     */
    function selectAccessory(accessoryId) {
        if (accessoryId === playerAvatarAccessory) accessoryId = null;
        if (accessoryId !== null && !LOBBY_AVATAR_ACCESSORY_SET.has(accessoryId)) return;
        playerAvatarAccessory = accessoryId;
        changeAvatar();
    }

    /**
     * The vote on the game music. The counts are on the board; here only the
     * own vote and a sign on the music that plays in the waiting room.
     */
    function renderMusicVote() {
        lobbyMusicOptionsEl.replaceChildren(
            ...LOBBY_MUSIC_VOTE_OPTIONS.map((opt) => {
                const btn = make('button', 'music-option', opt.label);
                btn.type = 'button';
                btn.dataset.choice = opt.id;
                const chosen = opt.id === playerVote;
                btn.classList.toggle('selected', chosen);
                btn.setAttribute('aria-pressed', String(chosen));
                btn.disabled = playerLobbyMusicLocked || LOBBY_MUSIC_VOTE_DISABLED.has(opt.id);
                const audible = opt.id !== 'none' && opt.id === playerLobbyHostMusic;
                if (audible && !playerLobbyMusicLocked) {
                    btn.append(
                        globalThis.symbols.icon('sound', 18),
                        make('span', 'sr-only', '(läuft gerade)')
                    );
                }
                btn.addEventListener('click', () => castMusicVote(opt.id));
                return btn;
            })
        );
        const winner = LOBBY_MUSIC_VOTE_OPTIONS.find((o) => o.id === playerLobbyMusicWinner);
        lobbyMusicStatusEl.textContent = playerLobbyMusicLocked
            ? `Gewählt: ${winner?.label ?? 'Keine Musik'}`
            : '';
    }

    /**
     * Sends a music vote to the server (idempotent — re-clicks just resend).
     * @param {string} choice
     */
    function castMusicVote(choice) {
        if (playerLobbyMusicLocked) return;
        if (!LOBBY_MUSIC_VOTE_IDS.has(choice)) return;
        if (LOBBY_MUSIC_VOTE_DISABLED.has(choice)) return;
        playerVote = choice;
        if (playerWs && playerWs.readyState === WebSocket.OPEN) {
            playerWs.send(JSON.stringify({ type: 'cast_music_vote', choice }));
        }
        renderMusicVote();
    }

    /** Today's topics as one line of text. */
    function renderCategories() {
        const topics = Array.isArray(playerLobbyCategories) ? playerLobbyCategories : [];
        lobbyCategoriesEl.classList.toggle('hidden', topics.length === 0);
        lobbyCategoriesListEl.textContent = topics.join(', ');
    }

    /**
     * @param {string} [name]
     */
    function greet(name) {
        lobbyWelcomeTitle.textContent = name ? `Du bist drin, ${name}!` : 'Du bist drin!';
    }

    /**
     * One-time renders + timebox start when the waiting room first appears.
     * Idempotent — reentry on reconnect is fine.
     */
    function enterLobbyUI() {
        if (!playerLobbyAvatarRendered) renderAvatarBuilder();
        renderMusicVote();
        renderCategories();
        // Suppress page-level navigation (back arrow, Datenschutz link)
        // while the player is in a room — accidental taps would drop them
        // out with no graceful way back. Cleared in resetPlayerStateAndUI.
        document.body.classList.add('player-in-game');
    }

    if (!isPlayerInitialized) {
        // logger.log("Setting up player event listeners for the first time.");

        // Restore previously chosen avatar (if any) so returning players don't redo it.
        try {
            const stored = localStorage.getItem(LOBBY_AVATAR_STORAGE_KEY);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (parsed && LOBBY_AVATAR_BASE_SET.has(parsed.base)) {
                    playerAvatarBase = parsed.base;
                    playerAvatarAccessory =
                        parsed.accessory && LOBBY_AVATAR_ACCESSORY_SET.has(parsed.accessory)
                            ? parsed.accessory
                            : null;
                    playerAvatar = composeAvatar(playerAvatarBase, playerAvatarAccessory);
                }
            }
        } catch {
            /* private mode or stale schema */
        }

        joinBtn.addEventListener('click', async () => {
            const roomCode = roomCodeInput.value.trim().replaceAll(/\s/g, ''); // Remove spaces
            const typedName = playerNameInput.value.trim();
            const playerName = sanitizePlayerName(typedName);

            if (!roomCode) {
                showMessage('Bitte gib einen Raum-Code ein.', 'error');
                return;
            }
            if (typedName && !playerName) {
                showMessage(
                    'Bitte gib einen Namen aus Buchstaben oder Ziffern ein – Emojis gehen nur als Avatar.',
                    'error'
                );
                return;
            }
            // Use a default name if player doesn't provide one
            const finalPlayerName = playerName || 'Spieler ' + generateAlphanumericId(4);
            initPlayerConnection(roomCode, finalPlayerName);
        });

        // The phone keyboard's "Weiter"/"Los" key: code → name → join.
        roomCodeInput.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            playerNameInput.focus();
        });
        playerNameInput.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            // A held key auto-repeats; joining hides the form, so a second
            // Enter must not start a second connection.
            if (e.repeat || joinForm.classList.contains('hidden')) return;
            joinBtn.click();
        });

        submitAnswerBtn.addEventListener('click', async () => {
            if (playerHasSubmitted) return;
            if (selectedAnswers.length === 0) {
                return;
            }

            // Send first, then mark submitted. Doing it the other way around
            // lets a closed-but-not-yet-noticed socket silently swallow the
            // answer while locking the UI in "submitted" state — the host
            // never receives it and the player can't retry on reconnect.
            if (!playerWs || playerWs.readyState !== WebSocket.OPEN) {
                showMessage(
                    'Verbindung unterbrochen. Antwort konnte nicht gesendet werden.',
                    'error'
                );
                return;
            }
            try {
                playerWs.send(
                    JSON.stringify({
                        type: 'submit_answer',
                        answerData: selectedAnswers,
                        answerTime: new Date().toISOString(),
                    })
                );
            } catch {
                showMessage(
                    'Verbindung unterbrochen. Antwort konnte nicht gesendet werden.',
                    'error'
                );
                return;
            }

            playerHasSubmitted = true;
            lockAnswers();

            if (playerTimerInterval) {
                clearInterval(playerTimerInterval);
                playerTimerInterval = null;
            }
        });

        playAgainBtn.addEventListener('click', () => {
            // The listeners stay bound (re-running the setup used to add a
            // second copy of every handler for each game played).
            resetPlayerStateAndUI();
            showView('role-selection');
        });

        // Clean up on window unload using fetch+keepalive for reliable delivery
        if (playerBeforeUnloadHandler) {
            window.removeEventListener('beforeunload', playerBeforeUnloadHandler);
        }
        playerBeforeUnloadHandler = () => {
            if (playerWs) playerWs.close();
        };
        window.addEventListener('beforeunload', playerBeforeUnloadHandler);

        isPlayerInitialized = true;
    }

    roomCodeInput.value = '';
    playerNameInput.value = '';
    joinForm.classList.remove('hidden');
    waitingRoom.classList.add('hidden');
    playerQuestionView.classList.add('hidden');
    playerResultView.classList.add('hidden');
    playerFinalResultView.classList.add('hidden');

    // Auto-reconnect player if called with reconnectInfo (page reload scenario)
    if (reconnectInfo && reconnectInfo.roomId && reconnectInfo.sessionId) {
        playerCurrentId = reconnectInfo.sessionId;
        const name = reconnectInfo.playerName || 'Spieler';
        initPlayerConnection(reconnectInfo.roomId, name);
    }

    /**
     * Initializes WebSocket connection for the player and joins a room.
     * @param {string} roomCode - The room code to join.
     * @param {string} pName - The player's name.
     */
    async function initPlayerConnection(roomCode, pName) {
        playerRoomId = roomCode;
        playerSuppressReconnect = false;
        // Counter now lives at module scope (see top of file). Reset here for
        // a fresh join so a previous session's counter doesn't leak in.
        playerWsReconnectAttempts = 0;

        // Check for existing session (reconnection)
        const existingSession = getPlayerSession(playerRoomId);
        const existingSessionId = existingSession ? existingSession.playerId : null;

        // Lock the name on reconnect: the server ignores `playerName` on a
        // sessionId-bearing join, so anything the user typed in the join
        // form would be silently dropped (host kept showing the old name).
        // Override `pName` so local UI matches the server-authoritative name.
        if (existingSessionId && existingSession.playerName) {
            if (pName && pName !== existingSession.playerName) {
                showMessage(
                    `Du bist bereits als "${existingSession.playerName}" in diesem Raum angemeldet.`,
                    'info'
                );
            }
            pName = existingSession.playerName;
        }

        joinForm.classList.add('hidden');
        waitingRoom.classList.remove('hidden');
        waitingMessage.textContent = 'Verbindung wird aufgebaut …';
        enterLobbyUI();

        // Join retries while a restarted server waits for the host to restore
        // the room (see the ROOM_NOT_FOUND branch below).
        let roomWaitRetries = 0;

        /**
         * Forward a WebSocket 'message' event to the parsing/dispatch helpers.
         * Top-level (relative to initPlayerConnection) so the inline callback in
         * `.then((ws) => ...)` doesn't push us past 4 levels of nesting.
         * @param {MessageEvent} event
         */
        function onPlayerWsMessage(event) {
            // Credit liveness to the receiving socket; ignore frames still
            // arriving on a socket that has already been replaced.
            const socket = event.currentTarget;
            markAlive(socket);
            if (socket !== playerWs) return;
            handlePlayerMessage(event.data);
        }

        /**
         * Handle a single player-side message (defined here so it closes over
         * `roomCode`, `pName`, etc. without bumping the inline-callback nesting
         * past 4 levels — sonarjs/no-nested-functions).
         * @param {string} data - Raw WebSocket message payload.
         */
        function handlePlayerMessage(data) {
            let msg;
            try {
                msg = JSON.parse(data);
            } catch {
                return;
            }
            dispatchPlayerMessage(msg);
        }

        /**
         * Dispatch a parsed player-side message to the appropriate handler.
         * @param {object} msg
         */
        function dispatchPlayerMessage(msg) {
            switch (msg.type) {
                case 'joined': {
                    playerCurrentId = msg.sessionId;
                    playerHistory = loadHistory(roomCode);
                    playerScore = msg.score || 0;
                    roomWaitRetries = 0;
                    // Server has accepted us — safe to reset the reconnect
                    // budget. Doing this here (rather than on TCP open) means
                    // a socket that opens but immediately closes won't zero
                    // out the counter.
                    playerWsReconnectAttempts = 0;
                    savePlayerSession(roomCode, msg.sessionId, msg.playerName || pName);
                    saveActiveSession('player', roomCode, msg.sessionId, msg.playerName || pName);
                    {
                        const parsed = parseAvatarString(msg.avatar);
                        if (parsed) {
                            playerAvatarBase = parsed.base;
                            playerAvatarAccessory = parsed.accessory;
                            playerAvatar = composeAvatar(playerAvatarBase, playerAvatarAccessory);
                            if (playerLobbyAvatarRendered) renderAvatarBuilder();
                        }
                    }
                    if (Array.isArray(msg.categories)) playerLobbyCategories = msg.categories;
                    playerLobbyMusicLocked = !!msg.musicLocked;
                    playerLobbyMusicWinner = msg.musicWinner || null;
                    if (typeof msg.lobbyMusic === 'string') playerLobbyHostMusic = msg.lobbyMusic;

                    // Phase-aware view selection. The lobby UI only makes
                    // sense while the room is in 'lobby'; for any other phase
                    // a 'question' or 'result' message will follow this one
                    // and complete the transition.
                    const phase = typeof msg.phase === 'string' ? msg.phase : 'lobby';
                    if (phase === 'lobby') {
                        greet(msg.playerName || pName);
                        waitingMessage.textContent = 'Bau deine Figur, bis es losgeht.';
                        waitingRoom.classList.remove('in-game');
                        enterLobbyUI();
                    } else if (phase === 'result') {
                        // Between questions: no replay payload, so park them
                        // in a slim "quiz running" view until the next
                        // question arrives.
                        waitingMessage.textContent =
                            'Das Quiz läuft. Gleich kommt die nächste Frage.';
                        waitingRoom.classList.add('in-game');
                        waitingRoom.classList.remove('hidden');
                        playerQuestionView.classList.add('hidden');
                        playerResultView.classList.add('hidden');
                        playerFinalResultView.classList.add('hidden');
                    } else {
                        // 'question' or 'final': the next replay message
                        // takes over the view. Set a generic in-game text
                        // so the brief flicker (before the replay arrives)
                        // doesn't show the stale "Du bist drin — warten auf
                        // den Host" lobby line.
                        waitingMessage.textContent = 'Du bist wieder dabei.';
                        waitingRoom.classList.add('in-game');
                    }
                    break;
                }

                case 'lobby_music': {
                    if (typeof msg.theme === 'string') {
                        playerLobbyHostMusic = msg.theme;
                        renderMusicVote();
                    }
                    break;
                }

                case 'categories': {
                    playerLobbyCategories = Array.isArray(msg.categories) ? msg.categories : [];
                    renderCategories();
                    break;
                }

                case 'music_vote_update': {
                    playerLobbyMusicLocked = !!msg.locked;
                    if (msg.winner) playerLobbyMusicWinner = msg.winner;
                    renderMusicVote();
                    break;
                }

                case 'question': {
                    playerCurrentQuestionOptions = msg.options;
                    selectedAnswers = [];
                    playerCurrentQuestionIndex = msg.index;
                    playerCurrentRound = {
                        index: msg.index,
                        total: msg.total,
                        topics: Array.isArray(msg.categories) ? msg.categories : [],
                        doublePoints: msg.doublePoints === true,
                    };
                    // Pass `alreadySubmitted` so the option buttons + submit
                    // button render directly into their final disabled state.
                    // Previously displayQuestion always rendered them enabled,
                    // then the alreadySubmitted branch below disabled them —
                    // leaving a brief window where a fast tap could fire a
                    // duplicate submit.
                    displayQuestion(msg);
                    // Use server-computed remaining seconds so the player's
                    // local clock is never compared against the server epoch.
                    // For initial broadcasts remaining === duration; for
                    // reconnects the server pre-calculates the true remainder.
                    const remaining =
                        typeof msg.remaining === 'number'
                            ? Math.max(0, msg.remaining)
                            : msg.duration;
                    startPlayerTimer(remaining);
                    break;
                }

                case 'result': {
                    // A replay (final standings sent on reconnect) has no
                    // question to be stale against: after a reload the local
                    // index is back at -1, which used to discard it and leave
                    // the player stuck on "Quiz läuft".
                    if (msg.isReplay) {
                        playerScore = msg.playerScore || playerScore;
                        displayFinalResult(msg);
                        break;
                    }
                    if (
                        playerCurrentQuestionIndex !== -1 &&
                        msg.questionIndex !== undefined &&
                        msg.questionIndex !== playerCurrentQuestionIndex
                    ) {
                        logger.log(
                            `Ignoring stale result for question ${msg.questionIndex}, current is ${playerCurrentQuestionIndex}`
                        );
                        break;
                    }
                    const oldScore = playerScore;
                    playerScore = msg.playerScore || playerScore;
                    const gainedPoints = playerScore - oldScore;
                    displayResult(msg, selectedAnswers, playerScore, gainedPoints);
                    // The last result stays, too, until the podium is out.
                    if (msg.isFinal) pendingFinalResultData = msg;
                    break;
                }

                case 'reveal_final': {
                    // The podium is out: now the own place, in sync with it.
                    if (pendingFinalResultData) {
                        displayFinalResult({ ...pendingFinalResultData, revealed: true });
                    }
                    break;
                }

                case 'quiz_terminated': {
                    showMessage('Der Host hat das Quiz beendet.', 'info');
                    resetPlayerStateAndUI();
                    showView('role-selection');
                    break;
                }

                case 'name_changed': {
                    if (typeof msg.name !== 'string' || !msg.name) break;
                    pName = msg.name;
                    savePlayerSession(roomCode, playerCurrentId, pName);
                    saveActiveSession('player', roomCode, playerCurrentId, pName);
                    greet(pName);
                    showMessage(`Die Lehrkraft hat deinen Namen geändert: ${pName}`, 'info');
                    break;
                }

                case 'server_restarting': {
                    waitingMessage.textContent = 'Server startet neu – gleich geht es weiter …';
                    break;
                }

                case 'error': {
                    handlePlayerError(msg);
                    break;
                }
            }
        }

        /**
         * Only join failures end the session. Everything else (a rate-limit
         * warning, a late answer) is a toast — it used to reset the player
         * to the start screen.
         * @param {{code?: string, message?: string}} msg
         */
        function handlePlayerError(msg) {
            // A known seat whose room is gone: most likely the server just
            // restarted and the host has not restored the room yet. Keep
            // asking for a while instead of throwing the player out.
            const roomMayComeBack =
                msg.code === 'ROOM_NOT_FOUND' &&
                !!playerCurrentId &&
                roomWaitRetries < ROOM_WAIT_MAX_RETRIES;
            if (roomMayComeBack) {
                roomWaitRetries++;
                waitingMessage.textContent = 'Warte auf den Host – Raum wird wiederhergestellt …';
                const socket = playerWs;
                setTimeout(() => {
                    if (socket !== playerWs || socket.readyState !== WebSocket.OPEN) return;
                    socket.send(
                        JSON.stringify({
                            type: 'join',
                            roomCode,
                            playerName: pName,
                            sessionId: playerCurrentId,
                            avatar: playerAvatar || '',
                        })
                    );
                }, ROOM_WAIT_RETRY_MS);
                return;
            }
            if (msg.code === 'ROOM_NOT_FOUND' || FATAL_JOIN_CODES.has(msg.code)) {
                showMessage(msg.message || 'Beitritt nicht möglich.', 'error');
                resetPlayerStateAndUI();
                document.querySelector('#role-selection').classList.remove('hidden');
                showView('role-selection');
                return;
            }
            if (msg.code === 'RATE_LIMITED' || msg.code === 'ALREADY_JOINED') return;
            showMessage(msg.message || 'Unbekannter Fehler', 'error');
        }

        /**
         * Increment the attempt counter and surface the reconnect status to
         * the user. Called from both the close handler and the catch block
         * of connectPlayerWs.
         */
        function announceReconnect() {
            playerWsReconnectAttempts++;
            const msg = `Verbindung unterbrochen. Reconnect ${playerWsReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}…`;
            waitingMessage.textContent = msg;
            showMessage(msg, 'info');
        }

        /**
         * Connect (or reconnect) the player WebSocket. Single entry point for
         * initial join, close-handler-triggered reconnect, visibilitychange,
         * and `online`. Guards keep concurrent invocations from racing; a
         * failed connect schedules another attempt instead of giving up.
         */
        async function connectPlayerWs() {
            if (playerReconnecting) return;
            if (playerSuppressReconnect) return;
            if (!playerRoomId) return;
            if (playerWs && playerWs.readyState === WebSocket.OPEN) return;
            if (playerWsReconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
                showMessage(
                    'Verbindung zum Quiz-Raum verloren. Bitte lade die Seite neu.',
                    'error'
                );
                resetPlayerStateAndUI();
                return;
            }
            playerReconnecting = true;
            let ws;
            try {
                ws = await connectWithRetry(WS_URL);
            } catch {
                playerReconnecting = false;
                if (playerSuppressReconnect) return;
                // Schedule another attempt instead of stranding the user.
                // A single flaky uplink can exhaust connectWithRetry's
                // inner budget; we still have plenty of outer budget left.
                announceReconnect();
                const delay = reconnectBackoffMs(playerWsReconnectAttempts);
                setTimeout(connectPlayerWs, delay);
                return;
            }
            playerWs = ws;
            logger.log('Player WebSocket connected');
            playerHeartbeat = stopHeartbeat(playerHeartbeat);
            playerHeartbeat = startHeartbeat(playerWs);
            // Counter resets in the 'joined' message handler — only after
            // the server acknowledges us, so a socket that opens and then
            // immediately closes (e.g. bad routing, server overload at
            // handshake) doesn't prematurely zero the counter.
            playerWs.send(
                JSON.stringify({
                    type: 'join',
                    roomCode: roomCode,
                    playerName: pName,
                    sessionId: existingSessionId || playerCurrentId,
                    avatar: playerAvatar || '',
                })
            );

            playerWs.addEventListener('message', onPlayerWsMessage);
            playerWs.addEventListener('close', (event) => {
                // Stale-close guard: ignore if this ws has been replaced.
                if (ws !== playerWs) return;
                logger.log('Player WebSocket closed');
                playerHeartbeat = stopHeartbeat(playerHeartbeat);
                if (event.code === CLOSE_SESSION_REPLACED) {
                    // This seat is now open in another tab or device. Don't
                    // fight over it (and keep the saved session for that tab).
                    playerSuppressReconnect = true;
                    waitingMessage.textContent =
                        'Du spielst jetzt in einem anderen Fenster weiter.';
                    showMessage('Du spielst jetzt in einem anderen Fenster weiter.', 'info');
                    return;
                }
                if (playerSuppressReconnect) return;
                if (!playerRoomId || !playerCurrentId) return;
                announceReconnect();
                const delay = reconnectBackoffMs(playerWsReconnectAttempts);
                setTimeout(connectPlayerWs, delay);
            });
            playerWs.addEventListener('error', onPlayerWsError);
            playerReconnecting = false;
        }

        playerConnectFn = connectPlayerWs;
        connectPlayerWs();
    }

    /**
     * Starts the player's timer for the current question.
     * @param {number} durationSeconds - The total duration of the timer in seconds.
     */
    function startPlayerTimer(durationSeconds) {
        playerTimerBar.style.width = '100%';
        playerTimerSeconds.textContent = String(Math.ceil(durationSeconds));
        if (playerTimerInterval) clearInterval(playerTimerInterval);
        submitAnswerBtn.classList.remove('pulse-cta');

        const totalDurationMs = durationSeconds * 1000;
        const timerStartTime = Date.now();

        playerTimerInterval = setInterval(() => {
            const elapsed = Date.now() - timerStartTime;
            const remaining = Math.max(0, totalDurationMs - elapsed);
            playerTimerBar.style.width = `${(remaining / totalDurationMs) * 100}%`;
            playerTimerSeconds.textContent = String(Math.ceil(remaining / 1000));

            if (!playerHasSubmitted && remaining > 0 && remaining <= 3000) {
                submitAnswerBtn.classList.add('pulse-cta');
            }

            if (remaining <= 0) {
                clearInterval(playerTimerInterval);
                playerTimerInterval = null;
                // Auto-submit current selections if player hasn't already
                // submitted. Send first, set the flag only on success — a
                // closed-but-not-yet-noticed socket would otherwise lock the
                // player into "submitted" with the host never having received
                // the answer. After timer expiry the question is over for
                // them either way, so failure just means they don't score.
                if (!playerHasSubmitted) {
                    let sent = false;
                    if (playerWs && playerWs.readyState === WebSocket.OPEN) {
                        try {
                            playerWs.send(
                                JSON.stringify({
                                    type: 'submit_answer',
                                    answerData: selectedAnswers,
                                    answerTime: new Date().toISOString(),
                                })
                            );
                            sent = true;
                        } catch {
                            sent = false;
                        }
                    }
                    if (sent) {
                        playerHasSubmitted = true;
                        playerWasAutoSubmitted = selectedAnswers.length > 0;
                    } else {
                        showMessage(
                            'Verbindung unterbrochen. Antwort konnte nicht gesendet werden.',
                            'error'
                        );
                    }
                }
                lockAnswers('Die Zeit ist um');
            }
        }, 100); // Update every 100ms
    }

    /** Pending result celebration, cancelled when the next question arrives. */
    let resultCelebrationTimer = null;

    /**
     * Displays the question and options for the player.
     * @param {object} qData - The question data received from the host.
     */
    function displayQuestion(qData) {
        // The new question gets the stage to itself: nothing from the last
        // result may still be flying. A clean cut rather than a fade — the
        // question is timed, so it can't wait for one.
        clearTimeout(resultCelebrationTimer);
        globalThis.confetti?.clear(1);
        for (const el of document.querySelectorAll('.confetti-avatar')) el.remove();
        waitingRoom.classList.add('hidden');
        playerResultView.classList.add('hidden');
        playerQuestionView.classList.remove('hidden');
        flyInElement(playerQuestionView);

        playerQuestionTextEl.textContent = qData.question;
        playerQuestionTextEl.classList.toggle('long', qData.question.length > 110);
        renderQuestionCode(playerQuestionCodeEl, qData.code, qData.codeLanguage);
        playerQuestionCounterEl.textContent = `Frage ${qData.index + 1} von ${qData.total}`;

        selectedAnswers = []; // Ensure selectedAnswers is reset for a new question
        playerHasSubmitted = false;
        playerWasAutoSubmitted = false;
        matchSelection = null;
        playerCurrentMatching = matchingLayoutOf(qData);
        optionsContainer.classList.toggle(
            'options-dense',
            !playerCurrentMatching && qData.options.length > 5
        );
        optionsContainer.classList.remove('is-locked', 'long-left', 'long-right');
        playerQuestionView.querySelector('.phone-timer').style.visibility = '';
        submitAnswerBtn.classList.remove('pulse-cta');

        // qData.options are already shuffled from the host
        if (playerCurrentMatching) renderMatchingBoard();
        else
            optionsContainer.replaceChildren(
                ...qData.options.map((option, i) => optionButton(option, i))
            );
        updateSubmitButton();

        // After a reconnect in the middle of a question the answer may already
        // be in: lock in the same paint instead of enable→disable.
        if (qData.alreadySubmitted) {
            playerHasSubmitted = true;
            lockAnswers();
        }
    }

    /**
     * One answer to tap. Any number may be right, so each has its own tick.
     * @param {string} option
     * @param {number} index
     * @returns {HTMLButtonElement}
     */
    function optionButton(option, index) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'option-btn';
        const letter = letterBadge(index);
        letter.setAttribute('aria-hidden', 'true');
        const tick = make('span', 'option-tick');
        tick.append(globalThis.symbols.icon('check', 20, 4));
        btn.append(letter, make('span', 'option-text', option), tick);
        btn.setAttribute('aria-pressed', 'false');
        btn.addEventListener('click', () => {
            const pos = selectedAnswers.indexOf(index);
            if (pos === -1) selectedAnswers.push(index);
            else selectedAnswers.splice(pos, 1);
            btn.classList.toggle('selected', pos === -1);
            btn.setAttribute('aria-pressed', String(pos === -1));
            updateSubmitButton();
        });
        return btn;
    }

    /**
     * The button says what to do until there is something to send. It is
     * always there: appearing under the finger that taps the last answer
     * would send by accident.
     */
    function updateSubmitButton() {
        const empty = selectedAnswers.length === 0;
        const hint = playerCurrentMatching
            ? 'Erst links, dann rechts antippen'
            : 'Eine oder mehrere antippen';
        submitAnswerBtn.textContent = empty ? hint : 'Absenden';
        submitAnswerBtn.disabled = empty;
    }

    /**
     * Nothing more to change: the answer is sent or the time is over.
     * @param {string} [text] - without it: the answer has been sent
     */
    function lockAnswers(text) {
        for (const btn of optionsContainer.querySelectorAll('button')) btn.disabled = true;
        optionsContainer.classList.add('is-locked');
        submitAnswerBtn.disabled = true;
        submitAnswerBtn.classList.remove('pulse-cta');
        playerQuestionView.querySelector('.phone-timer').style.visibility = 'hidden';
        if (text && !playerHasSubmitted) {
            submitAnswerBtn.textContent = text;
            return;
        }
        // Say that it worked: a merely greyed-out button left players unsure
        // whether their tap had registered.
        submitAnswerBtn.replaceChildren(globalThis.symbols.icon('check', 22, 3), 'Gesendet');
    }

    let matchSelection = null;

    /**
     * The matching board: the pairs made so far as joined tiles, below them
     * what is still loose. Pairs stay in `selectedAnswers` as index pairs.
     */
    function renderMatchingBoard() {
        const layout = playerCurrentMatching;
        const options = playerCurrentQuestionOptions;
        const pairs = [];
        for (let i = 0; i + 1 < selectedAnswers.length; i += 2) {
            pairs.push([selectedAnswers[i], selectedAnswers[i + 1]]);
        }
        setMatchingColumns(
            optionsContainer,
            options.slice(0, layout.left),
            options.slice(layout.left)
        );
        optionsContainer.replaceChildren();

        if (pairs.length > 0) {
            const list = make('ul', 'match-pairs');
            list.append(...pairs.map(([l, r], i) => matchPairRow(i, options[l], options[r])));
            optionsContainer.append(list);
        }

        const usedLeft = new Set(pairs.map(([l]) => l));
        const usedRight = new Set(pairs.map(([, r]) => r));
        const freeLeft = [];
        for (let i = 0; i < layout.left; i++) {
            if (layout.reuseLeft || !usedLeft.has(i)) freeLeft.push(i);
        }
        const freeRight = [];
        for (let i = layout.left; i < options.length; i++) {
            if (layout.reuseRight || !usedRight.has(i)) freeRight.push(i);
        }
        // The columns stay while another pair can still be made.
        if (freeLeft.length > 0 && freeRight.length > 0 && pairs.length < MAX_LIVE_MATCHING_PAIRS) {
            const cols = make('div', 'match-cols');
            cols.append(
                matchColumn('Begriff', 'left', freeLeft),
                matchColumn('Passt zu', 'right', freeRight)
            );
            optionsContainer.append(cols);
        }

        const count = `${pairs.length} von ${layout.pairs} Paaren`;
        const note = matchingReuseNote(layout);
        optionsContainer.append(make('p', 'match-progress', note ? `${count}. ${note}` : count));
        updateSubmitButton();
    }

    /**
     * Two joined tiles; the knot between them parts them again.
     * @param {number} i - position of the pair
     * @param {string} term
     * @param {string} assignment
     * @returns {HTMLLIElement}
     */
    function matchPairRow(i, term, assignment) {
        const unlink = make('button', 'match-unlink');
        unlink.type = 'button';
        unlink.setAttribute('aria-label', `Paar lösen: ${term} und ${assignment}`);
        const knot = document.createElement('span');
        knot.append(globalThis.symbols.icon('cross', 14, 3));
        unlink.append(knot);
        unlink.addEventListener('click', () => {
            if (playerHasSubmitted) return;
            selectedAnswers.splice(i * 2, 2);
            renderMatchingBoard();
            optionsContainer.querySelector('.match-unlink, .match-item')?.focus({
                preventScroll: true,
            });
        });
        const li = make('li', 'match-pair');
        li.append(make('span', 'match-tile', term), unlink, make('span', 'match-tile', assignment));
        return li;
    }

    /**
     * One column of loose tiles.
     * @param {string} title
     * @param {'left'|'right'} side
     * @param {number[]} indices - options still free on this side
     * @returns {HTMLDivElement}
     */
    function matchColumn(title, side, indices) {
        const col = make('div', 'match-col');
        col.append(make('p', 'match-col-title', title));
        for (const index of indices) {
            const btn = make('button', 'match-item', playerCurrentQuestionOptions[index]);
            btn.type = 'button';
            btn.dataset.side = side;
            btn.dataset.index = String(index);
            const selected = matchSelection?.side === side && matchSelection.index === index;
            btn.classList.toggle('selected', selected);
            btn.setAttribute('aria-pressed', String(selected));
            btn.addEventListener('click', () => pickMatchItem(side, index));
            col.append(btn);
        }
        return col;
    }

    /**
     * A tap on a tile: select it, or — with a tile of the other column
     * selected — pair the two. Keyboard focus stays on the board.
     * @param {'left'|'right'} side
     * @param {number} index
     */
    function pickMatchItem(side, index) {
        if (playerHasSubmitted) return;
        const hadFocus = optionsContainer.contains(document.activeElement);
        if (!matchSelection || matchSelection.side === side) {
            const same = matchSelection?.side === side && matchSelection.index === index;
            matchSelection = same ? null : { side, index };
        } else {
            const [l, r] =
                side === 'left' ? [index, matchSelection.index] : [matchSelection.index, index];
            matchSelection = null;
            if (!pairKeys(selectedAnswers).has(`${l}:${r}`)) selectedAnswers.push(l, r);
        }
        renderMatchingBoard();
        if (hadFocus) {
            const again = optionsContainer.querySelector(
                `.match-item[data-side="${side}"][data-index="${index}"]`
            );
            (again || optionsContainer.querySelector('.match-item, .match-unlink'))?.focus({
                preventScroll: true,
            });
        }
    }

    /**
     * The own result after a question, while the board shows the solution.
     * @param {object} rData - { correct, isFinal, place, ... }
     * @param {number[]} playerAnswer
     * @param {number} currentScore
     * @param {number} gainedPoints
     */
    function displayResult(rData, playerAnswer, currentScore, gainedPoints = 0) {
        waitingRoom.classList.add('hidden');
        playerQuestionView.classList.add('hidden');
        playerResultView.classList.remove('hidden');
        flyInElement(playerResultView);
        globalThis.scrollTo?.(0, 0);

        // A matching round compares pairs ("term:assignment"), multiple
        // choice compares option indices; the verdicts are the same.
        const matching = Boolean(playerCurrentMatching);
        const chosen = matching ? pairKeys(playerAnswer) : new Set(playerAnswer || []);
        const right = matching ? pairKeys(rData.correct) : new Set(rData.correct);
        const found = [...chosen].filter((item) => right.has(item)).length;
        const state = verdictOf(found, right.size, chosen.size);

        document.querySelector('#result-position').textContent =
            `Frage ${playerCurrentRound.index + 1} von ${playerCurrentRound.total}`;
        document.querySelector('#result-status').dataset.state = state;
        document.querySelector('#result-label').textContent = VERDICTS[state];
        const marks = { correct: [3, 76, 'check'], partial: [1, 56] };
        document
            .querySelector('#result-icon')
            .replaceChildren(
                ...(marks[state] ? [globalThis.symbols.levelMark(...marks[state])] : [])
            );
        showPoints(gainedPoints);

        // One thing at a time: the result slides in, the points pop (CSS delay),
        // then — once they have landed — the celebration.
        clearTimeout(resultCelebrationTimer);
        if (state === 'correct') {
            const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            resultCelebrationTimer = setTimeout(() => triggerConfetti(), reduce ? 0 : 950);
        }

        const line = verdictLine(state, {
            found,
            wrong: chosen.size - found,
            rights: right.size,
            matching,
        });
        resultDisplay.replaceChildren(...(line ? [make('p', '', line)] : []));
        if (gainedPoints > 0 && playerCurrentRound.doublePoints) {
            resultDisplay.prepend(make('p', '', 'Doppelte Punkte'));
        }
        if (state !== 'correct') {
            resultDisplay.append(
                matching ? pairRows(rData.correct, chosen) : optionRows(right, chosen)
            );
        }
        if (playerWasAutoSubmitted) {
            resultDisplay.append(
                make('p', 'auto-submit-note', 'Bei Zeitablauf gesendet, ohne Bonus für Tempo.')
            );
        }

        rememberRound(state);
        fillResultBoxes(rData, state, currentScore);
        waitingForNext.textContent = rData.isFinal
            ? 'Gleich kommt die Siegerehrung an der Tafel.'
            : 'Gleich geht es an der Tafel weiter.';
    }

    /**
     * The points of the round, popping in; nothing when there were none.
     * @param {number} gained
     */
    function showPoints(gained) {
        const el = document.querySelector('#result-points-pop');
        el.classList.toggle('hidden', gained <= 0);
        el.classList.remove('animate-pop');
        el.textContent = gained > 0 ? `+${formatPoints(gained)}` : '';
        if (gained <= 0) return;
        // Force reflow so the animation can replay on repeat rounds — toggling
        // the class within the same frame wouldn't restart it.
        el.getBoundingClientRect();
        el.classList.add('animate-pop');
    }

    /**
     * Below the verdict: places gained, how the quiz goes so far, and after a
     * wrong answer a reason to go on.
     * @param {object} rData
     * @param {string} state
     * @param {number} currentScore
     */
    function fillResultBoxes(rData, state, currentScore) {
        const up = rData.place?.up || 0;
        const moved = document.querySelector('#result-moved');
        // The final place stays a secret until the podium.
        moved.classList.toggle('hidden', up === 0 || rData.isFinal || state === 'incorrect');
        moved.replaceChildren(
            make('strong', '', `${up} ${up === 1 ? 'Platz' : 'Plätze'} nach vorn`)
        );

        const full = fullRounds(playerHistory);
        const part = playerHistory.filter((r) => r.state === 'part').length;
        let streak = 0;
        while (playerHistory.at(-1 - streak)?.state === 'full') streak++;
        const details = [pointsText(currentScore)];
        if (part > 0) details.push(`${part} zum Teil richtig`);
        else if (streak > 1) details.push(`${streak} in Folge`);
        const text = document.createElement('div');
        text.append(
            make('strong', '', `${full} von ${playerHistory.length} richtig`),
            make('p', '', details.join(', '))
        );
        // "0 von 3 richtig" helps nobody: the box comes with the first success.
        const tally = document.querySelector('#result-tally');
        tally.classList.toggle('hidden', full + part === 0);
        tally.replaceChildren(tallyBars(playerHistory.slice(-8)), text);

        const left = playerCurrentRound.total - playerCurrentRound.index - 1;
        document
            .querySelector('#result-hope')
            .classList.toggle('hidden', left < 1 || state === 'correct' || state === 'partial');
    }

    /**
     * One small bar per question; decorative, the text beside it counts.
     * @param {Array<{state: string}>} rounds
     * @returns {HTMLElement}
     */
    function tallyBars(rounds) {
        const bars = make('span', 'tally');
        bars.setAttribute('aria-hidden', 'true');
        for (const round of rounds) {
            const bar = document.createElement('i');
            bar.dataset.state = round.state;
            bars.append(bar);
        }
        return bars;
    }

    /**
     * The end of the quiz on the phone: the own place only (the board shows
     * the five in front), what went well, and the class goal.
     * @param {object} frData - final 'result' message; `revealed` once the
     *   podium is out
     */
    function displayFinalResult(frData) {
        for (const view of [playerQuestionView, playerResultView, waitingRoom]) {
            view.classList.add('hidden');
        }
        playerFinalResultView.classList.remove('hidden');
        flyInElement(playerFinalResultView);
        globalThis.scrollTo?.(0, 0);
        pendingFinalResultData = frData;

        document.querySelector('#final-avatar').textContent = playerAvatar;
        const headline = document.querySelector('#final-headline');
        const line = document.querySelector('#final-line');
        headline.classList.toggle('calm', !frData.revealed);
        playAgainBtn.classList.toggle('hidden', !frData.revealed);
        if (!frData.revealed) {
            headline.textContent = 'Gleich kommt die Siegerehrung';
            line.textContent = 'Schau zur Tafel.';
            return;
        }

        const full = fullRounds(playerHistory);
        const right = full > 0 ? `${full} von ${playerHistory.length} richtig` : '';
        const rank = frData.place?.rank;
        const place = rank ? `Platz ${rank}` : '';
        // The better news is the headline: the place in front, the own answers
        // further back. With few right answers neither is good news, and the
        // place is left out.
        let parts = [right, place];
        if (rank <= 10) parts = [place, right];
        else if (full < playerHistory.length / 3) parts = ['Geschafft!', right];
        const [lead, ...details] = parts.filter(Boolean);
        headline.textContent = lead || 'Geschafft!';
        if (playerScore >= 1) details.push(pointsText(playerScore));
        line.textContent = details.join(', ') || 'Danke fürs Mitspielen!';
        fillOwnTopics();
        fillOwnTeam(frData.team);
    }

    /** The own answers per topic, what went best first. */
    function fillOwnTopics() {
        const topics = new Map();
        for (const round of playerHistory) {
            for (const topic of round.topics) {
                topics.set(topic, [...(topics.get(topic) ?? []), round]);
            }
        }
        const rows = [...topics]
            .toSorted((a, b) => successShare(b[1]) - successShare(a[1]))
            .map(([topic, rounds]) => {
                const full = fullRounds(rounds);
                const count = `${full} von ${rounds.length}`;
                const li = document.createElement('li');
                li.append(textSpan(topic));
                if (rounds.length > 8) li.append(textSpan(count));
                else li.append(tallyBars(rounds), make('span', 'sr-only', `${count} richtig`));
                return li;
            });
        document.querySelector('#final-topics').classList.toggle('hidden', rows.length === 0);
        document.querySelector('#final-topics-list').replaceChildren(...rows);
    }

    /**
     * What the class did together.
     * @param {{percent: number, goal: number|null}} [team]
     */
    function fillOwnTeam(team) {
        const el = document.querySelector('#final-team');
        el.classList.toggle('hidden', !team);
        if (!team) return;
        const reached = team.goal !== null && team.percent >= team.goal;
        el.classList.toggle('reached', reached);
        if (reached) {
            el.replaceChildren(
                globalThis.symbols.levelMark(3, 30, 'check'),
                textSpan('Klassenziel geschafft!')
            );
        } else {
            el.replaceChildren(textSpan(`Gemeinsam ${team.percent} % richtig`));
        }
    }

    /**
     * Resets the player's state and UI to the initial join form.
     */
    function resetPlayerStateAndUI() {
        clearActiveSession();
        if (playerWs) {
            playerSuppressReconnect = true;
            playerWs.close();
            playerWs = null;
        }
        playerConnectFn = null;

        playerScore = 0;
        playerHistory = [];
        selectedAnswers = [];
        pendingFinalResultData = null;
        playerCurrentQuestionOptions = [];
        playerCurrentMatching = null;
        playerCurrentQuestionIndex = -1;
        playerRoomId = null;
        playerCurrentId = null;
        // Restore page-level navigation (back arrow, Datenschutz footer).
        document.body.classList.remove('player-in-game');

        roomCodeInput.value = '';
        playerNameInput.value = '';
        joinForm.classList.remove('hidden');
        waitingRoom.classList.add('hidden');
        playerQuestionView.classList.add('hidden');
        playerResultView.classList.add('hidden');
        playerFinalResultView.classList.add('hidden');
        optionsContainer.innerHTML = '';
        resultDisplay.innerHTML = '';
    }
}
