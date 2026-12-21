/**
 * Flashcards Learning App - Main JavaScript Module
 * Manages flashcard decks, quiz logic, and user interactions
 */

// ============================================================================
// Performance Utilities
// ============================================================================

/**
 * Debounce function - delays execution until after wait time has elapsed
 * @param {(...args: unknown[]) => void} func - Function to debounce
 * @param {number} wait - Delay in milliseconds
 * @returns {(...args: unknown[]) => void} Debounced function
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Throttle function - ensures function is called at most once per interval
 * @param {(...args: unknown[]) => void} func - Function to throttle
 * @param {number} limit - Time limit in milliseconds
 * @returns {(...args: unknown[]) => void} Throttled function
 */
function throttle(func, limit) {
    let inThrottle;
    return function executedFunction(...args) {
        if (!inThrottle) {
            func.apply(this, args);
            inThrottle = true;
            setTimeout(() => (inThrottle = false), limit);
        }
    };
}

// ============================================================================
// Global State Management
// ============================================================================

/** @type {Array<object>} Current set of cards being studied */
let cards = [];

/** @type {number} Index of the currently displayed card */
let currentCardIndex = 0;

/** @type {number} Count of correctly answered cards */
let correctCount = 0;

/** @type {number} Count of incorrectly answered cards */
let incorrectCount = 0;

/** @type {Array<number|null>} Per-card answer score 0..1 (1=correct, partial allowed; null=not answered) */
let answeredCards = [];

/** @type {boolean} Flag to prevent double-marking answers */
let isAnswered = false;

/** @type {Array<string>} Names of currently active decks */
let activeDecks = [];

/** @type {{[deckName: string]: {cards: Array}}} Saved decks from localStorage */
let savedDecks = {};

// ── Deck-picker selection model ─────────────────────────────────────────────
// The picker's selection (which categories, which card types) is the source of
// truth here rather than in the DOM, so it survives a full re-render — e.g. when
// the user types in the search box, which rebuilds the list. Keys use a NUL
// separator that cannot appear in topic/category names.
const SEL_SEP = '\u0000';
/** @type {Set<string>} Checked categories, keyed `topicKey\0category`. */
let selectedCategories = new Set();
/** @type {Set<string>} Type chips turned OFF (default is on), keyed `topicKey\0category\0type`. */
let deselectedChips = new Set();
/** @type {Set<string>} Topic keys whose category panel is open (survives re-renders). */
const expandedTopics = new Set();

/** @type {boolean} The only deck was opened once; closing it by hand then sticks. */
let openedSingleTopic = false;
/** Counter for unique ids linking each topic toggle to its panel. */
let topicPanelSeq = 0;
/**
 * @param {string} topicKey
 * @param {string} category
 * @returns {string}
 */
const catKey = (topicKey, category) => `${topicKey}${SEL_SEP}${category}`;
/**
 * @param {string} topicKey
 * @param {string} category
 * @param {'mc'|'text'|'matching'} type
 * @returns {string}
 */
const chipKey = (topicKey, category, type) => `${topicKey}${SEL_SEP}${category}${SEL_SEP}${type}`;

/** @type {Array<number>} Selected option indices for multiple choice questions */
let selectedOptionIndices = [];

/**
 * @type {null | {
 *   mode: 'recall'|'pickLabel'|'pickMedia',
 *   card: object,
 *   cfg: object,
 *   choices: Array<{card: object, isCorrect: boolean, text?: string, media?: string}>|null,
 *   selectedIndex: number,
 * }} Per-showing state for the current "identify" card (which of the three
 * modes is active, the generated choices, and the learner's selection).
 */
let identifyState = null;

/** @type {Array<[number, number]>} Matching pairs: array of [leftIndex, shuffledRightIndex] tuples */
let matchingPairs = [];

/** @type {Array<{original: number, text: string}>} Shuffled right column items for matching */
let shuffledRightItems = [];

/** @type {number|null} Currently selected left item index for matching (null if none) */
let selectedLeftIndex = null;

/** @type {number|null} Currently selected right item index for matching (null if none) */
let selectedRightIndex = null;

/** @type {HTMLElement[]} DOM element references for left column items, indexed by leftIndex */
let leftItemEls = [];

/** @type {HTMLElement[]} DOM element references for right column items, indexed by shuffledRightIndex */
let rightItemEls = [];

/** @type {number[]} Display order of unpaired left indices (restored to original slot on unlink) */
let unpairedLeftOrder = [];

/** @type {number[]} Display order of unpaired right shuffled indices */
let unpairedRightOrder = [];

/** @type {number[]} Required pairing count per shuffled right item (0 for distractors; effectiveCapacity = max(count, 1)) */
let rightRequiredCount = [];

/** @type {number[]} Required pairing count per left item (defaults to 1) */
let leftRequiredCount = [];

/** @type {number} Total required pairings for the current matching card */
let matchingRequiredCount = 0;

/** @type {boolean} True when any right item can accept more than one left item */
let isMultiRight = false;

/** @type {boolean} True when any left item can pair with more than one right item */
let isMultiLeft = false;

/** @type {boolean} True when multi-pairing is possible in either direction */
let isMultiCard = false;

/** @type {{[deckName: string]: {correct: number, incorrect: number, total: number}}} Statistics per deck */
let deckStats = {};

/** @type {string} Current study mode: 'spaced-repetition' (quiz) or 'read-through' (book view) */
let studyMode = 'spaced-repetition';

/**
 * Cram-oriented repetition ladder. Students typically repeat decks intensively
 * over the few days before an exam, so the steps expand from minutes to days
 * instead of the classic SM-2 day/week/month scale. The times only decide the
 * order of the cards; students never see them.
 */
const SR_STEP_MINUTES = [10, 30, 120, 480, 1440, 4320, 10_080];

/** Score at or above which an answer advances the card one ladder step */
const SR_PASS_SCORE = 0.8;

/** Score below which the card falls back to the first ladder step */
const SR_FAIL_SCORE = 0.5;

/** Default Lernstand target (%) at which a set of cards counts as "mastered". */
const MASTERY_TARGET = 85;

/**
 * Higher bar for identify decks: learning a whole roster (a class, a set of
 * flags…) means knowing *everyone*, so a set made up entirely of identify cards
 * only counts as mastered at 95 %, not the usual 85 %.
 */
const MASTERY_TARGET_IDENTIFY = 95;

/** How well a card sits (cardLevel), in words; signs and colours: icons.js, theme.css. */
const LEVEL_WORDS = ['Üben', 'Wackelt', 'Fast', 'Sitzt'];

/** Knowledge (0–1, see cardKnowledge) from which a card counts as sitting. */
const SITS_FROM = 0.8;

/** Card types: name and icon (icons.js: typeIcon) wherever a deck is described. */
const TYPE_INFO = {
    mc: { name: 'Multiple Choice', icon: 'mc' },
    text: { name: 'Freitext', icon: 'text' },
    matching: { name: 'Zuordnen', icon: 'match' },
    identify: { name: 'Erkennen', icon: 'other' },
};

/** @type {{[cardKey: string]: {step: number, repetitions: number, nextReview: Date, lastReview?: Date, history: number[], confHistory: Array<number|null>}}} Spaced repetition data per card */
let spacedRepetitionData = {};

/**
 * Self-assessment mode: capture the student's confidence before the answer is
 * revealed, then feed back how well that estimate matched reality. On by
 * default; the choice is persisted, so opting out sticks.
 * @type {boolean}
 */
let calibrationMode = true;

/** @type {number|null} Confidence for the current card: 1=unsicher, 2=mittel, 3=sicher (null if unset) */
let currentConfidence = null;

/** @type {Array<{confidence: number, score: number}>} Confidence vs. outcome for the current session */
let sessionCalibration = [];

// ── Progress / meta-assessment journals (the "Lernreise") ──────────────────
/** @type {Array<{date:string, overallPercent:number, attempted:number, total:number, masteredCount:number, calibration:number|null, perDeck:object}>} Daily Lernstand snapshots */
let lernstandHistory = [];

/** @type {Array<{endedAt:string, deckNames:string[], cardsAnswered:number, correct:number, avgScore:number, avgConfidence:number|null}>} Completed-session log */
let sessionHistory = [];

/** @type {{deckMastered: object, bestSessionScore: number}} Earned milestones */
let achievements = { deckMastered: {}, bestSessionScore: 0 };

/** @type {string|null} Optional exam date (YYYY-MM-DD) for the readiness countdown */
let examDate = null;

/** @type {number} Overall Lernstand of the active decks when the current session started */
let sessionStartLernstand = 0;

/** @type {number} How many cards of this round were sitting before it started */
let sessionStartSitting = 0;

/**
 * @type {string} Active scope of the Fortschritt → Übersicht dashboard:
 * '__all__' for the whole library, or a topic key (one imported ZIP/deck).
 * Held in memory only — resets to the overview each fresh session.
 */
let progressScopeKey = '__all__';

// ============================================================================
// DOM Elements Cache
// ============================================================================

let fileInput;
let appContent;
let appTitle;
let deckSignEl;
let roundBarEl;
let cardsPositionEl;
let cardsTotalEl;
let questionText;
let questionBack;
let questionCode;
let questionBackCode;
let answerText;
let userAnswerInput;
let userAnswerContainer;
let userAnswerDisplay;
let optionsContainer;
let optionsContainerBack;
let standardAnswerContainer;
let textExplanationContainer;
let textExplanationContent;
let showAnswerBtn;
let recallRating;
let nextCardBtn;
let calibrationModeCheckbox;
let confidencePrompt;
let feedbackElement;
let finalScoreElement;
let deckStatsContainer;
let restartBtn;
let uploadNewBtn;
let returnToSrBtn;
let errorMessageElement;
let flipCard;
let cardContainer;
let startSelectedDecksBtn;
let readModeBtn;
let selectAllDecksBtn;
let deselectAllDecksBtn;
let deckSearchInput;
let srBucketsDisplay;
let startSelectedBucketsBtn;
let selectAllBucketsBtn;
let deselectAllBucketsBtn;
let cleanupOrphansBtn;
let bookView;
let progressView;
let hubOverview;
let hubManage;
let bookViewCards;
let bookViewTitle;
let undoBtn;
let exportBackupBtn;
let matchingContainer;
let matchingResultContainer;
let identifyMediaEl;
let identifyChoicesEl;
let identifyResultContainer;
let answerVerdictEl;
let mcExplanationsToggle;
let calibrationCueEl;
let sessionNoteEl;
let feedbackProgressBtn;
let bookViewImportLink;
let matchingPairedSection = null;
let matchingUnpairedSection = null;
let matchingUnpairedLeftCol = null;
let matchingUnpairedRightCol = null;
let matchingProgressEl = null;

/** @type {Array<object>} Undo stack for going back during quiz */
let undoStack = [];

// What the current round has written into the progress journals so far (session
// log entry, Lernstand snapshot). Kept up to date with every answer, so a round
// that is left early counts too.
let roundRecord = null;

/** @type {object|null} Achievements before the results screen, for undo from there. */
let achievementsBeforeResults = null;

// ============================================================================
// Initialization
// ============================================================================

/**
 * Initialize DOM elements and set up event listeners
 * Called when DOM content is loaded
 */
function initializeApp() {
    // Cache DOM elements
    fileInput = document.querySelector('#file-input');
    appContent = document.querySelector('#app-content');
    appTitle = document.querySelector('#app-title');
    deckSignEl = document.querySelector('#deck-sign');
    roundBarEl = document.querySelector('#round-bar');
    cardsPositionEl = document.querySelector('#cards-position');
    cardsTotalEl = document.querySelector('#cards-total');
    questionText = document.querySelector('#question-text');
    questionBack = document.querySelector('#question-back');
    questionCode = document.querySelector('#question-code');
    questionBackCode = document.querySelector('#question-back-code');
    answerText = document.querySelector('#answer-text');
    userAnswerInput = document.querySelector('#user-answer-input');
    userAnswerContainer = document.querySelector('#user-answer-container');
    userAnswerDisplay = document.querySelector('#user-answer-display');
    optionsContainer = document.querySelector('#options-container');
    optionsContainerBack = document.querySelector('#options-container-back');
    standardAnswerContainer = document.querySelector('#standard-answer-container');
    textExplanationContainer = document.querySelector('#text-explanation-container');
    textExplanationContent = document.querySelector('#text-explanation-content');
    showAnswerBtn = document.querySelector('#show-answer');
    recallRating = document.querySelector('#recall-rating');
    nextCardBtn = document.querySelector('#next-card');
    calibrationModeCheckbox = document.querySelector('#calibration-mode');
    confidencePrompt = document.querySelector('#confidence-prompt');
    feedbackElement = document.querySelector('#feedback');
    finalScoreElement = document.querySelector('#final-score');
    deckStatsContainer = document.querySelector('#deck-stats-container');
    restartBtn = document.querySelector('#restart-btn');
    uploadNewBtn = document.querySelector('#upload-new-btn');
    returnToSrBtn = document.querySelector('#return-to-sr-btn');
    errorMessageElement = document.querySelector('#error-message');
    flipCard = document.querySelector('#flip-card');
    cardContainer = document.querySelector('#card-container');
    startSelectedDecksBtn = document.querySelector('#start-selected-decks');
    readModeBtn = document.querySelector('#read-mode-btn');
    selectAllDecksBtn = document.querySelector('#select-all-decks');
    deselectAllDecksBtn = document.querySelector('#deselect-all-decks');
    deckSearchInput = document.querySelector('#deck-search');
    srBucketsDisplay = document.querySelector('#sr-buckets-display');
    startSelectedBucketsBtn = document.querySelector('#start-selected-buckets');
    selectAllBucketsBtn = document.querySelector('#select-all-buckets');
    deselectAllBucketsBtn = document.querySelector('#deselect-all-buckets');
    cleanupOrphansBtn = document.querySelector('#cleanup-orphans-btn');
    bookView = document.querySelector('#book-view');
    progressView = document.querySelector('#progress-view');
    hubOverview = document.querySelector('#hub-overview');
    hubManage = document.querySelector('#hub-manage');
    bookViewCards = document.querySelector('#book-view-cards');
    bookViewTitle = document.querySelector('#book-view-title');
    undoBtn = document.querySelector('#undo-btn');
    exportBackupBtn = document.querySelector('#export-backup-btn');
    matchingContainer = document.querySelector('#matching-container');
    matchingResultContainer = document.querySelector('#matching-result-container');
    identifyMediaEl = document.querySelector('#identify-media');
    identifyChoicesEl = document.querySelector('#identify-choices');
    identifyResultContainer = document.querySelector('#identify-result-container');
    answerVerdictEl = document.querySelector('#answer-verdict');
    mcExplanationsToggle = document.querySelector('#mc-explanations-toggle');
    calibrationCueEl = document.querySelector('#calibration-cue');
    sessionNoteEl = document.querySelector('#session-note');
    feedbackProgressBtn = document.querySelector('#feedback-progress-btn');
    bookViewImportLink = document.querySelector('#book-view-import');
    matchingContainer.addEventListener('keydown', (e) => {
        if (matchingDrag) return; // never re-render mid-drag (would break pointer capture)
        if (e.key === 'Escape' && (selectedLeftIndex !== null || selectedRightIndex !== null)) {
            selectedLeftIndex = null;
            selectedRightIndex = null;
            renderMatchingPairs();
        }
    });

    // Set up event listeners with debouncing/throttling for performance
    fileInput.addEventListener('change', handleFileUpload);
    // No time-based throttle: it silently dropped a legitimate reveal that
    // came within 300 ms of the previous one (e.g. right after an undo).
    // showAnswer itself ignores repeats while the card is already flipped.
    showAnswerBtn.addEventListener('click', showAnswer);
    // Graded self-rating (text cards): the rating IS the "continue" action —
    // the student has already read the answer on the back. Closure first: the
    // chosen rating stays marked for a beat (a full score gets its confetti
    // from the button), then the next card comes in.
    recallRating.addEventListener('click', (e) => {
        const btn = e.target.closest('.recall-rating-btn');
        if (!btn || isAnswered) return;
        const score = Number(btn.dataset.score);
        markAnswer(score, { fromRating: true });
        recallRating.classList.add('decided');
        btn.classList.add('chosen');
        if (score >= 0.999) {
            triggerConfetti('pop', btn);
            later(showNextCard, CLOSURE_MS);
        } else {
            later(showNextCard, STAMP_MS);
        }
    });
    nextCardBtn.addEventListener('click', showNextCard);
    restartBtn.addEventListener('click', throttle(restartQuiz, 500));
    uploadNewBtn.addEventListener('click', throttle(resetAndUpload, 500));
    returnToSrBtn.addEventListener('click', throttle(returnToSRManager, 500));
    // Two actions on the selected decks; the "Nur falsche" filter (below)
    // applies to both. Reading skips the quiz and opens the book view.
    startSelectedDecksBtn.addEventListener(
        'click',
        throttle(() => {
            studyMode = 'spaced-repetition';
            startSelectedDecks();
        }, 500)
    );
    readModeBtn.addEventListener(
        'click',
        throttle(() => {
            studyMode = 'read-through';
            startSelectedDecks();
        }, 500)
    );
    selectAllDecksBtn.addEventListener('click', selectAllDecks);
    deselectAllDecksBtn.addEventListener('click', deselectAllDecks);
    deckSearchInput.addEventListener('input', debounce(handleDeckSearch, 250));
    for (const tab of document.querySelectorAll('.hub-tab')) {
        tab.addEventListener('click', () => switchHubTab(tab.dataset.tab));
    }
    startSelectedBucketsBtn.addEventListener('click', throttle(startSelectedBuckets, 500));
    selectAllBucketsBtn.addEventListener('click', selectAllSRBuckets);
    deselectAllBucketsBtn.addEventListener('click', deselectAllSRBuckets);
    cleanupOrphansBtn.addEventListener('click', throttle(cleanupOrphanedSRData, 500));
    setupSrBucketDelegation();
    document.querySelector('#book-view-csv').addEventListener('click', throttle(exportToCsv, 300));
    document
        .querySelector('#book-view-anki')
        .addEventListener('click', throttle(exportToAnki, 300));
    undoBtn.addEventListener('click', throttle(undoLastAnswer, 300));
    exportBackupBtn.addEventListener('click', throttle(exportBackup, 500));
    // Both open the same picker: handleFileUpload tells decks and backups apart.
    for (const id of ['#import-file-btn', '#import-backup-btn']) {
        document.querySelector(id).addEventListener('click', () => fileInput.click());
    }
    feedbackProgressBtn.addEventListener(
        'click',
        throttle(() => {
            resetAndUpload();
            openProgressView('overview');
        }, 500)
    );

    // Self-assessment option (persisted, on by default). It lives on the deck
    // picker, so it's only set before a session starts — updateCardContent reads
    // calibrationMode per card; no live mid-quiz toggling needed.
    const storedCalibration = readStorage('calibrationMode');
    calibrationMode = storedCalibration === null ? true : storedCalibration === '1';
    calibrationModeCheckbox.checked = calibrationMode;
    // The card gets another height when the window changes, and halfway through
    // the turn, when the rows of buttons below it swap. Runs before the paint.
    new ResizeObserver(() => {
        if (cards.length > 0 && cardContainer.offsetParent) fitCard(visibleCardContent());
    }).observe(cardContainer);

    calibrationModeCheckbox.addEventListener('change', () => {
        calibrationMode = calibrationModeCheckbox.checked;
        persistToStorage('calibrationMode', calibrationMode ? '1' : '0');
    });
    confidencePrompt.addEventListener('click', (e) => {
        const btn = e.target.closest('.confidence-btn');
        if (!btn) return;
        currentConfidence = Number(btn.dataset.confidence);
        for (const b of confidencePrompt.querySelectorAll('.confidence-btn')) {
            const isSel = b === btn;
            b.classList.toggle('selected', isSel);
            b.setAttribute('aria-pressed', String(isSel));
        }
    });

    // Drop zone drag-and-drop
    setupDropZone();

    mcExplanationsToggle.addEventListener('click', () => toggleMcExplanations());

    // Add Enter key support for answer submission
    userAnswerInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            showAnswer();
        }
    });

    // Global keyboard shortcuts for study flow
    document.addEventListener('keydown', handleGlobalKeyboard);

    // Keyboard hints toggle
    const hintsToggle = document.querySelector('.keyboard-hints-toggle');
    const hintsPanel = document.querySelector('.keyboard-hints-panel');
    if (hintsToggle && hintsPanel) {
        hintsToggle.addEventListener('click', () => {
            const open = hintsPanel.classList.toggle('hidden') === false;
            hintsToggle.setAttribute('aria-expanded', String(open));
        });
        // The panel drops down over the card: any click elsewhere or Escape
        // closes it, instead of only the ⌨ button.
        document.addEventListener('click', (e) => {
            if (!hintsPanel.classList.contains('hidden') && !e.target.closest('#keyboard-hints')) {
                hintsPanel.classList.add('hidden');
                hintsToggle.setAttribute('aria-expanded', 'false');
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !hintsPanel.classList.contains('hidden')) {
                hintsPanel.classList.add('hidden');
                hintsToggle.setAttribute('aria-expanded', 'false');
            }
        });
    }

    // Back-link: target index.html from the deck-picker, but stay on
    // cards.html (reload to a clean picker) while a quiz or Lesemodus
    // is active — so users don't lose context with one stray click.
    setupBackLink();

    // Hide the next button initially
    nextCardBtn.hidden = true;

    // Load saved decks + study data first, then render (so knowledge badges and
    // the menu summary have their data on the very first paint). Snapshots are
    // recorded per completed session (in showFeedback), not on app open.
    loadSavedDecks();
    loadSpacedRepetitionData();
    loadProgressData();
    loadDeckSelection();
    displaySavedDecks();
    setupTabSync();

    // Set up service worker update listener
    setupServiceWorkerUpdates();

    // Deep link: cards.html?import=<library-deck-id>
    handleLibraryImportDeepLink();
}

// ============================================================================
// Keyboard Navigation
// ============================================================================

/**
 * Global keyboard shortcut handler for the study flow.
 * Delegates to screen-specific sub-handlers.
 * @param e
 */
function handleGlobalKeyboard(e) {
    // Don't intercept when typing in an input, textarea, or select
    if (
        e.target.tagName === 'INPUT' ||
        e.target.tagName === 'TEXTAREA' ||
        e.target.tagName === 'SELECT'
    ) {
        return;
    }
    // Leave browser/OS shortcuts alone (Ctrl+1 = first tab, Alt+Backspace, …);
    // they used to toggle option 1 and have their default prevented.
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    // A held key acts once: its repeats used to run through several cards,
    // turning and skipping them. Scrolling with the arrows may repeat.
    if (
        e.repeat &&
        /^(?:Enter|Backspace|[\d A-Za-z])$/.test(e.key) &&
        !appContent.classList.contains('hidden')
    ) {
        e.preventDefault();
        return;
    }
    // Space/Enter on a focused control activates *that* control natively
    // (undo button, matching item, explanation marker …) instead of also
    // revealing the answer or skipping to the next card.
    if (
        (e.key === ' ' || e.key === 'Enter') &&
        e.target instanceof Element &&
        e.target.closest(
            'button, a[href], summary, [role="button"], [role="checkbox"], [role="radio"], [role="option"]'
        )
    ) {
        return;
    }

    // Toggle keyboard hints with ?
    if (e.key === '?') {
        const hintsPanel = document.querySelector('.keyboard-hints-panel');
        if (hintsPanel) {
            const open = hintsPanel.classList.toggle('hidden') === false;
            document
                .querySelector('.keyboard-hints-toggle')
                ?.setAttribute('aria-expanded', String(open));
        }
        return;
    }

    // Only handle shortcuts when quiz is active
    if (appContent.classList.contains('hidden')) {
        return;
    }

    // Undo: Backspace
    if (e.key === 'Backspace') {
        e.preventDefault();
        undoLastAnswer();
        return;
    }

    // Results/feedback screen
    if (!feedbackElement.classList.contains('hidden')) {
        handleFeedbackKeys(e);
        return;
    }

    // Card is hidden (shouldn't happen but safety check)
    if (cardContainer.classList.contains('hidden')) {
        return;
    }

    const isCardBack = flipCard.classList.contains('flipped');

    if (isCardBack) {
        handleCardBackKeys(e);
    } else {
        handleCardFrontKeys(e);
    }
}

/**
 * Handle keyboard shortcuts on card front (question side)
 * @param e
 */
function handleCardFrontKeys(e) {
    // Let the confidence buttons handle their own Space/Enter activation
    // instead of hijacking it to reveal the answer.
    if (e.target.closest('#confidence-prompt')) {
        return;
    }

    // U, M, S set the confidence on every card type.
    const confidence = { u: 1, m: 2, s: 3 }[e.key.toLowerCase()];
    if (confidence && !confidencePrompt.classList.contains('hidden')) {
        e.preventDefault();
        confidencePrompt.querySelector(`.confidence-btn[data-confidence="${confidence}"]`)?.click();
        return;
    }

    if (!matchingContainer.classList.contains('hidden')) {
        const digit = Number.parseInt(e.key);
        if (digit >= 1 && handleMatchingDigit(digit)) {
            e.preventDefault();
            return;
        }
    }

    // Space or Enter: show answer
    if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        showAnswerBtn.click();
        return;
    }

    // Identify pick modes (pickLabel / pickMedia): number keys 1-9 select a
    // choice by position, arrow keys move the selection (radio-group style).
    // Handled before the confidence shortcut so the digits pick a name/face
    // instead of setting confidence — mirroring how MC options claim 1-9.
    if (!identifyChoicesEl.classList.contains('hidden')) {
        const choices = [...identifyChoicesEl.querySelectorAll('.identify-choice')];
        if (choices.length > 0) {
            const pick = Number.parseInt(e.key);
            if (pick >= 1 && pick <= choices.length) {
                e.preventDefault();
                selectIdentifyChoice(pick - 1);
                return;
            }
            if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
                e.preventDefault();
                const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
                const cur = identifyState ? identifyState.selectedIndex : -1;
                let next;
                if (cur >= 0) {
                    next = (cur + (forward ? 1 : -1) + choices.length) % choices.length;
                } else {
                    next = forward ? 0 : choices.length - 1;
                }
                selectIdentifyChoice(next);
                return;
            }
        }
    }

    // Number keys 1-3: set the pre-reveal confidence — only on cards without MC
    // options or identify choices (text/matching), where the position shortcuts
    // above are inactive, so the digit shortcuts never collide.
    const confNum = Number.parseInt(e.key);
    if (
        !confidencePrompt.classList.contains('hidden') &&
        optionsContainer.classList.contains('hidden') &&
        matchingContainer.classList.contains('hidden') &&
        identifyChoicesEl.classList.contains('hidden') &&
        confNum >= 1 &&
        confNum <= 3
    ) {
        e.preventDefault();
        confidencePrompt.querySelector(`.confidence-btn[data-confidence="${confNum}"]`)?.click();
        return;
    }

    // Number keys 1-9: toggle MC option by position
    const num = Number.parseInt(e.key);
    if (num >= 1 && num <= 9) {
        const options = optionsContainer.querySelectorAll('.option-item');
        if (!optionsContainer.classList.contains('hidden') && num <= options.length) {
            e.preventDefault();
            const optionItem = options[num - 1];
            const checkbox = optionItem.querySelector('.option-checkbox');
            toggleOption(
                checkbox,
                optionItem,
                selectedOptionIndices,
                Number.parseInt(optionItem.dataset.index)
            );
        }
        return;
    }
    scrollCardByKey(e);
}

/**
 * Handle keyboard shortcuts on card back (answer side)
 * @param e
 */
function handleCardBackKeys(e) {
    // Enter or Space: next card (only when next button is visible)
    if ((e.key === 'Enter' || e.key === ' ') && !nextCardBtn.hidden) {
        e.preventDefault();
        nextCardBtn.click();
        return;
    }

    // Graded self-rating (text cards): keys 1-4 grade, arrows move focus.
    // Only active while the rating group is visible (MC cards are auto-scored).
    if (!recallRating.classList.contains('hidden')) {
        const ratingBtns = [...recallRating.querySelectorAll('.recall-rating-btn')];
        const num = Number.parseInt(e.key);
        if (num >= 1 && num <= ratingBtns.length) {
            e.preventDefault();
            ratingBtns[num - 1].click();
            return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const current = ratingBtns.indexOf(document.activeElement);
            const delta = e.key === 'ArrowRight' ? 1 : -1;
            const next =
                current < 0 ? 0 : Math.min(Math.max(current + delta, 0), ratingBtns.length - 1);
            ratingBtns[next].focus();
            return;
        }
    }

    // E: open/close all explanations of the card
    if (e.key.toLowerCase() === 'e') {
        if (!textExplanationContainer.classList.contains('hidden')) {
            e.preventDefault();
            toggleTextExplanation();
        } else if (!mcExplanationsToggle.hidden) {
            e.preventDefault();
            toggleMcExplanations();
        }
        return;
    }
    scrollCardByKey(e);
}

/**
 * Arrow up/down scroll a card that is longer than the window. The focus is on
 * the buttons below the card, so the browser would scroll the page instead.
 * @param {KeyboardEvent} e
 */
function scrollCardByKey(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const content = visibleCardContent();
    if (content.scrollHeight <= content.clientHeight + 1) return;
    e.preventDefault();
    content.scrollBy({
        top: (e.key === 'ArrowDown' ? 1 : -1) * content.clientHeight * 0.6,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
}

/**
 * Handle keyboard shortcuts on the results/feedback screen
 * @param e
 */
function handleFeedbackKeys(e) {
    if (e.key === 'Enter') {
        e.preventDefault();
        if (restartBtn.style.display !== 'none') {
            restartBtn.click();
        } else if (returnToSrBtn.style.display !== 'none') {
            returnToSrBtn.click();
        }
    }
    // Backspace on feedback also triggers undo (handled in parent)
}

/**
 * Set up listener for service worker updates
 * Shows notification when new version is available
 */
function setupServiceWorkerUpdates() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', (event) => {
            if (event.data && event.data.type === 'UPDATE_AVAILABLE') {
                showUpdateNotification();
            }
        });
    }
}

/**
 * Show update notification banner
 */
function showUpdateNotification() {
    // Don't show if already showing
    if (document.querySelector('#update-notification')) return;

    const notification = document.createElement('div');
    notification.id = 'update-notification';
    notification.setAttribute('role', 'status');

    const messageSpan = document.createElement('span');
    messageSpan.textContent = 'Eine neue Version ist da.';

    const updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.textContent = 'Neu laden';
    updateBtn.addEventListener('click', applyUpdate);

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.textContent = 'Später';
    dismissBtn.className = 'dismiss';
    dismissBtn.addEventListener('click', dismissUpdate);

    notification.append(messageSpan, updateBtn, dismissBtn);
    document.body.append(notification);
}

/**
 * Apply update by reloading the page
 */
function applyUpdate() {
    globalThis.location.reload();
}

/**
 * Dismiss update notification
 */
function dismissUpdate() {
    const notification = document.querySelector('#update-notification');
    if (notification) {
        notification.remove();
    }
}

// Initialize when DOM is ready. Guarded so the module can be require()'d in a
// non-browser context (the node:test suite) without a missing-addEventListener
// throw at load time.
if (typeof document !== 'undefined' && globalThis.addEventListener) {
    globalThis.addEventListener('DOMContentLoaded', initializeApp);
}

// ============================================================================
// File Upload Handlers
// ============================================================================

/**
 * Toggle visibility of JSON format example
 */
function toggleJsonSample() {
    const sampleJson = document.querySelector('#sample-json');
    const open = sampleJson.classList.toggle('hidden') === false;
    document.querySelector('.json-toggle').setAttribute('aria-expanded', String(open));
    if (open) sampleJson.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Exposed for the inline handler in cards.html's upload section. The SR-manager
// controls used to live here too, but they are now wired via event delegation
// (see setupSrBucketDelegation), so they no longer leak onto globalThis.
globalThis.toggleJsonSample = toggleJsonSample;

/**
 * Keep the header back-link in sync with the current view: from the
 * deck-picker it goes home (index.html); from an active quiz or
 * Lesemodus it returns to the cards.html picker so a single click
 * doesn't drop the user all the way out of the app.
 */
function setupBackLink() {
    const backLink = document.querySelector('.back-link');
    if (!backLink || !appContent || !bookView) return;

    const setLabel = (text) => {
        backLink.title = text;
        backLink.setAttribute('aria-label', text);
    };

    const update = () => {
        const inBookView = !bookView.classList.contains('hidden');
        const previewId = new URLSearchParams(location.search).get('preview');

        // Vorschau was opened from a library detail page — route back there
        // rather than to the cards.html deck-picker.
        if (inBookView && previewId) {
            backLink.href = `library.html?deck=${encodeURIComponent(previewId)}`;
            setLabel('Zurück zur Bibliothek');
            return;
        }

        const inSession =
            !appContent.classList.contains('hidden') ||
            inBookView ||
            (progressView && !progressView.classList.contains('hidden'));
        backLink.href = inSession ? 'cards.html' : 'index.html';
        setLabel(inSession ? 'Zur Deck-Auswahl' : 'Zur Startseite');
    };

    // From the Fortschritt hub, the ← is the single exit: soft-close it in place
    // (no reload) instead of navigating. Other views fall through to the href.
    backLink.addEventListener('click', (e) => {
        if (progressView && !progressView.classList.contains('hidden')) {
            e.preventDefault();
            closeProgressView();
        }
    });

    const observer = new MutationObserver(update);
    observer.observe(appContent, { attributes: true, attributeFilter: ['class'] });
    observer.observe(bookView, { attributes: true, attributeFilter: ['class'] });
    if (progressView) {
        observer.observe(progressView, { attributes: true, attributeFilter: ['class'] });
    }
    update();
}

/**
 * Set up drop zone for drag-and-drop file import
 */
function setupDropZone() {
    const dropZone = document.querySelector('#drop-zone');
    const pickerArea = document.querySelector('#file-input-container');
    if (!dropZone || !pickerArea) return;

    // Clicking (or Enter/Space on) the drop zone opens the file picker
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInput.click();
        }
    });

    // The whole picker accepts dropped files — once decks exist the big drop
    // zone collapses into two small buttons, and dropping should still work.
    pickerArea.addEventListener('dragenter', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        pickerArea.classList.add('is-dragging');
    });

    pickerArea.addEventListener('dragover', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        pickerArea.classList.add('is-dragging');
    });

    pickerArea.addEventListener('dragleave', (e) => {
        // Only when the pointer leaves the picker itself (not a child)
        if (!pickerArea.contains(e.relatedTarget)) {
            pickerArea.classList.remove('is-dragging');
        }
    });

    pickerArea.addEventListener('drop', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        pickerArea.classList.remove('is-dragging');
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            handleDroppedFiles(files);
        }
    });
}

/**
 * Whether a drag carries files (not, say, selected text).
 * @param {DragEvent} e
 * @returns {boolean}
 */
function hasFiles(e) {
    return Boolean(e.dataTransfer?.types?.includes('Files'));
}

/**
 * Handle files dropped onto the drop zone
 * @param {FileList} files - Dropped files
 */
async function handleDroppedFiles(files) {
    for (const file of files) {
        const isJson = file.type === 'application/json' || file.name.endsWith('.json');
        const isZip = file.type === 'application/zip' || file.name.endsWith('.zip');
        if (!isJson && !isZip) {
            showError('Bitte nur JSON- oder ZIP-Dateien ablegen.');
            continue;
        }
        // Create a synthetic event compatible with handleFileUpload.
        // Await so concurrent imports don't race on savedDecks / localStorage.
        const syntheticEvent = { target: { files: [file], value: '' } };
        await handleFileUpload(syntheticEvent);
    }
}

/**
 * Handle file upload - supports both JSON and ZIP files
 * @param {Event} event - File input change event
 */
async function handleFileUpload(event) {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    for (const file of files) {
        // Check if it's a ZIP file
        if (file.type === 'application/zip' || file.name.endsWith('.zip')) {
            // Create a synthetic single-file event for handleZipUpload.
            // Await so concurrent zips don't race on savedDecks / localStorage.
            const syntheticEvent = { target: { files: [file], value: '' } };
            await handleZipUpload(syntheticEvent);
            continue;
        }

        // Otherwise, treat it as JSON — peek to determine if backup or deck
        if (file.type !== 'application/json' && !file.name.endsWith('.json')) {
            showError('Bitte lade eine gültige JSON- oder ZIP-Datei hoch.');
            continue;
        }

        try {
            const text = await file.text();
            const data = sanitizeParsedJSON(JSON.parse(text));

            // Detect backup file: has flashcardDecks key
            if (data.flashcardDecks && typeof data.flashcardDecks === 'object' && !data.cards) {
                await handleBackupImport(data);
                continue;
            }

            // Otherwise treat as a card deck
            processJsonData(data, file.name);
        } catch (error) {
            showError('Fehler beim Lesen der JSON-Datei.');
            console.error(error);
        }
    }

    event.target.value = '';
}

/**
 * Handle ZIP file upload containing multiple JSON files
 * @param {Event} event - File input change event
 */
async function handleZipUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (file.type !== 'application/zip' && !file.name.endsWith('.zip')) {
        showError('Bitte lade eine gültige ZIP-Datei hoch.');
        return;
    }

    try {
        const buffer = await file.arrayBuffer();
        const zip = new JSZip();
        const zipContent = await zip.loadAsync(buffer);
        let errorCount = 0;
        let isStorageFull = false;
        let givenCards = 0;
        let keptCards = 0;
        const importedDeckNames = [];

        // ZIP basename serves as a topic-grouping fallback when an inner JSON has no meta.name.
        const zipBaseName = file.name.replace(/\.zip$/i, '');

        // Pre-pass: if the zip carries a manifest.json, use its meta as the
        // canonical deck-level metadata for every inner card file. Card JSONs
        // produced by the build pipeline no longer carry inline meta; the
        // ZIP-level manifest is the single source of truth.
        let manifestMeta = null;
        for (const [relPath, zipEntry] of Object.entries(zipContent.files)) {
            if (!zipEntry.dir && relPath.split('/').pop() === 'manifest.json') {
                try {
                    const parsed = sanitizeParsedJSON(JSON.parse(await zipEntry.async('string')));
                    if (parsed && typeof parsed.meta === 'object' && parsed.meta) {
                        manifestMeta = parsed.meta;
                    }
                } catch {
                    // ignore — fall back to per-file meta below
                }
                break;
            }
        }

        // Process each card JSON in the ZIP
        const promises = [];
        for (const [relativePath, zipEntry] of Object.entries(zipContent.files)) {
            if (zipEntry.dir) continue;
            const base = relativePath.split('/').pop();
            if (!relativePath.endsWith('.json') || base === 'manifest.json') continue;
            const promise = zipEntry.async('string').then((content) => {
                try {
                    const data = sanitizeParsedJSON(JSON.parse(content));

                    if (!data.cards || !Array.isArray(data.cards) || data.cards.length === 0) {
                        errorCount++;
                        return;
                    }

                    // Check card validity
                    const validCards = validateCards(foldIdentitySet(data));

                    if (validCards.length === 0) {
                        errorCount++;
                        return;
                    }

                    // Save the deck with filename as deck name
                    const deckName = base.replace('.json', '');
                    // Resolution order: inline meta on the card file (legacy
                    // back-compat) → zip-level manifest.json → zip basename.
                    const meta = (data.meta && typeof data.meta === 'object' && data.meta) ||
                        manifestMeta || { name: zipBaseName };
                    if (!saveToLocalStorage(deckName, validCards, meta)) {
                        isStorageFull = true;
                        return;
                    }
                    givenCards += data.cards.length;
                    keptCards += validCards.length;
                    importedDeckNames.push(deckName);
                } catch {
                    errorCount++;
                }
            });
            promises.push(promise);
        }

        await Promise.all(promises);

        if (importedDeckNames.length > 0) {
            displaySavedDecks('', importedDeckNames);
            const failureSuffix = errorCount > 0 ? `, ${errorCount} fehlgeschlagen` : '';
            const skipped = skippedNote(givenCards, keptCards);
            showMessage(
                `${importedDeckNames.length} Decks erfolgreich importiert${failureSuffix}. ${skipped}`.trim()
            );
        }
        if (isStorageFull) {
            showError(STORAGE_FULL);
        } else if (importedDeckNames.length === 0) {
            showError('Keine gültigen JSON-Dateien in der ZIP-Datei gefunden.');
        }

        // Reset the file input
        event.target.value = '';
    } catch (error) {
        showError('Fehler beim Entpacken der ZIP-Datei.');
        console.error(error);
    }
}

/**
 * Handle two library deep links:
 *   - cards.html?import=<id>  → real import: writes deck + library meta to
 *     localStorage, displays the deck-picker.
 *   - cards.html?preview=<id> → read-only preview: fetches and parses the
 *     deck in memory, opens the book view directly, writes nothing. The
 *     deck does not appear in savedDecks or localStorage; reload returns
 *     the user to a clean deck-picker.
 *
 * The URL parameter is stripped on completion so a refresh doesn't repeat
 * the action.
 */
async function handleLibraryImportDeepLink() {
    const params = new URLSearchParams(location.search);
    const importId = params.get('import');
    const previewId = params.get('preview');
    const id = importId || previewId;
    if (!id) return;
    const isPreview = !importId && Boolean(previewId);

    try {
        const manifestRes = await fetch('decks/library.json', { cache: 'no-cache' });
        if (!manifestRes.ok) throw new Error(`manifest HTTP ${manifestRes.status}`);
        const manifest = sanitizeParsedJSON(await manifestRes.json());
        if (!manifest || !Array.isArray(manifest.decks)) throw new Error('manifest malformed');

        const deckMeta = manifest.decks.find((d) => d.id === id);
        if (!deckMeta) {
            showError(`Bibliotheks-Deck „${id}“ wurde nicht gefunden.`);
            history.replaceState({}, '', 'cards.html');
            return;
        }

        const fileUrl = `decks/${encodeURIComponent(deckMeta.filename)}?v=${encodeURIComponent(deckMeta.version)}`;
        const fileRes = await fetch(fileUrl);
        if (!fileRes.ok) throw new Error(`deck HTTP ${fileRes.status}`);

        const isJson = /\.json$/i.test(deckMeta.filename);
        let entries;
        if (isJson) {
            entries = [{ name: deckMeta.filename, content: await fileRes.text() }];
        } else {
            if (typeof JSZip === 'undefined') throw new Error('JSZip nicht geladen');
            const zip = await JSZip.loadAsync(await fileRes.arrayBuffer());
            const zipEntries = Object.values(zip.files).filter(
                (e) => !e.dir && e.name.endsWith('.json')
            );
            entries = await Promise.all(
                zipEntries.map(async (e) => ({ name: e.name, content: await e.async('string') }))
            );
        }

        const importedDeckNames = [];
        const allCards = [];
        let isStorageFull = false;
        for (const entry of entries) {
            let data;
            try {
                data = sanitizeParsedJSON(JSON.parse(entry.content));
            } catch {
                continue;
            }
            if (!data || !Array.isArray(data.cards)) continue;
            const validCards = validateCards(foldIdentitySet(data));
            if (validCards.length === 0) continue;
            const deckName = entry.name
                .split('/')
                .pop()
                .replace(/\.json$/i, '');
            // Preview: don't touch localStorage or savedDecks at all.
            if (!isPreview) {
                // Fall back to library manifest meta (or zip basename) when the inner JSON omits it,
                // so all entries from the same library archive group into one topic.
                const zipBaseName = deckMeta.filename.replace(/\.(zip|json)$/i, '');
                const meta = (data && typeof data.meta === 'object' && data.meta) ||
                    deckMeta.meta || { name: zipBaseName };
                if (!saveToLocalStorage(deckName, validCards, meta)) {
                    isStorageFull = true;
                    break;
                }
            }
            importedDeckNames.push(deckName);
            for (const card of validCards) {
                allCards.push({ ...card, sourceDeck: deckName });
            }
        }

        if (isStorageFull) {
            // Not recorded as imported: the library keeps offering this version.
            showError(STORAGE_FULL);
            history.replaceState({}, '', 'cards.html');
            displaySavedDecks('', importedDeckNames);
            return;
        }

        if (importedDeckNames.length === 0) {
            showError(
                isPreview
                    ? 'Keine gültigen Karten in der Vorschau gefunden.'
                    : 'Keine gültigen Karten im Bibliotheks-Deck gefunden.'
            );
            history.replaceState({}, '', 'cards.html');
            return;
        }

        // Was an older copy of this library deck imported before? Then this is
        // an update (progress is kept for unchanged questions) — say so.
        let previousVersion = null;
        if (!isPreview) {
            // Persist library metadata so the detail page can show "imported" /
            // "update available" pills. Failure here is non-fatal.
            try {
                let libMeta = JSON.parse(localStorage.getItem('flashcardLibraryMeta') || '{}');
                libMeta = sanitizeParsedJSON(libMeta) || {};
                const previous = Object.values(libMeta).find(
                    (m) => m && m.libraryId === deckMeta.id
                );
                if (previous) previousVersion = previous.libraryVersion ?? null;
                for (const deckName of importedDeckNames) {
                    libMeta[deckName] = {
                        libraryId: deckMeta.id,
                        libraryVersion: deckMeta.version,
                        importedAt: new Date().toISOString(),
                    };
                }
                localStorage.setItem('flashcardLibraryMeta', JSON.stringify(libMeta));
            } catch (error) {
                console.warn('Could not persist library meta:', error);
            }
        }

        if (isPreview) {
            // Keep ?preview=<id> in the URL so the back-link can route to
            // library.html?deck=<id>, and a refresh re-renders cleanly.
            // Render the linear view directly — no deck-picker refresh,
            // because the deck was never saved and shouldn't appear there.
            openBookView(allCards, `Vorschau — ${deckMeta.title}`);
            // Offer the obvious next step right in the preview toolbar.
            bookViewImportLink.href = `cards.html?import=${encodeURIComponent(deckMeta.id)}`;
            bookViewImportLink.classList.remove('hidden');
        } else {
            history.replaceState({}, '', 'cards.html');
            displaySavedDecks('', importedDeckNames);
            let verb = 'importiert';
            if (previousVersion !== null) {
                verb =
                    previousVersion === deckMeta.version
                        ? 'ist bereit'
                        : 'aktualisiert, dein Fortschritt bleibt erhalten';
            }
            showMessage(`„${deckMeta.title}“ ${verb} (${allCards.length} Karten).`);
        }
    } catch (error) {
        console.error('Library deep-link failed:', error);
        showError(
            isPreview
                ? 'Vorschau konnte nicht geladen werden.'
                : 'Bibliotheks-Deck konnte nicht importiert werden.'
        );
        history.replaceState({}, '', 'cards.html');
    }
}

/**
 * Process already-parsed JSON data as a card deck
 * @param {object} data - Parsed JSON object
 * @param {string} fileName - Original file name for deck naming
 */
function processJsonData(data, fileName) {
    if (!data.cards || !Array.isArray(data.cards) || data.cards.length === 0) {
        showError(
            'Ungültiges JSON-Format. Bitte stelle sicher, dass deine Datei ein "cards" Array mit mindestens einer Karte enthält.'
        );
        return;
    }

    const validCards = validateCards(foldIdentitySet(data));

    if (validCards.length === 0) {
        showError(
            'Keine gültigen Karten gefunden. Jede Karte muss entweder ein "question" und ein "answer" Feld ODER ein "question", "options" und "correct" Feld haben.'
        );
        return;
    }

    const deckName = fileName.replace('.json', '');
    activeDecks = [deckName];

    const meta = data && typeof data.meta === 'object' ? data.meta : null;
    const saved = saveToLocalStorage(deckName, validCards, meta);
    updateAppTitle([deckName]);
    displaySavedDecks('', [deckName]);
    initializeQuiz(validCards.map((card) => ({ ...card, sourceDeck: deckName })));
    fileInput.value = '';
    // Starting the round clears the toasts, so these come after it.
    const skipped = skippedNote(data.cards.length, validCards.length);
    if (!saved) showError(STORAGE_FULL);
    else if (skipped) showMessage(skipped);
}

// ============================================================================
// Backup / stored-journal validation
// A backup is a file someone can hand around, and everything in it ends up in
// localStorage and later in the page. Only well-formed values survive.
// ============================================================================

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The calendar day where the student is. toISOString() gives the day in UTC:
 * yesterday's, for anyone studying after midnight.
 * @param {Date} [date]
 * @returns {string} YYYY-MM-DD
 */
function localDay(date = new Date()) {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * @param {unknown} v
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * @param {unknown} v
 * @returns {number} a percentage clamped to 0..100
 */
function percentOr0(v) {
    return Math.max(0, Math.min(100, finiteOr(v, 0)));
}

/**
 * @param {unknown} v
 * @returns {number} a non-negative integer count
 */
function countOr0(v) {
    return Math.max(0, Math.round(finiteOr(v, 0)));
}

/**
 * @param {unknown} v
 * @returns {boolean}
 */
function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Well-formed Lernstand snapshots only (see recordLernstandSnapshot).
 * @param {unknown} list
 * @returns {Array<object>}
 */
function sanitizeLernstandHistory(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const e of list.slice(-120)) {
        if (!isPlainObject(e) || typeof e.date !== 'string' || !ISO_DAY_RE.test(e.date)) continue;
        const perDeck = {};
        if (isPlainObject(e.perDeck)) {
            for (const [deck, v] of Object.entries(e.perDeck)) {
                if (typeof v === 'number' && Number.isFinite(v)) perDeck[deck] = percentOr0(v);
            }
        }
        out.push({
            date: e.date,
            overallPercent: percentOr0(e.overallPercent),
            attempted: countOr0(e.attempted),
            total: countOr0(e.total),
            masteredCount: countOr0(e.masteredCount),
            calibration: typeof e.calibration === 'number' ? percentOr0(e.calibration) : null,
            perDeck,
        });
    }
    return out;
}

/**
 * Well-formed session log entries only (see recordSession).
 * @param {unknown} list
 * @returns {Array<object>}
 */
function sanitizeSessionHistory(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const s of list.slice(-50)) {
        if (!isPlainObject(s) || typeof s.endedAt !== 'string') continue;
        const ended = new Date(s.endedAt);
        if (Number.isNaN(ended.getTime())) continue;
        out.push({
            endedAt: ended.toISOString(),
            deckNames: Array.isArray(s.deckNames)
                ? s.deckNames.filter((d) => typeof d === 'string')
                : [],
            cardsAnswered: countOr0(s.cardsAnswered),
            correct: Math.max(0, finiteOr(s.correct, 0)),
            avgScore: percentOr0(s.avgScore),
            avgConfidence:
                typeof s.avgConfidence === 'number' && Number.isFinite(s.avgConfidence)
                    ? Math.max(1, Math.min(3, s.avgConfidence))
                    : null,
        });
    }
    return out;
}

/**
 * @param {unknown} a
 * @returns {{deckMastered: object, bestSessionScore: number}}
 */
function sanitizeAchievements(a) {
    const out = { deckMastered: {}, bestSessionScore: 0 };
    if (!isPlainObject(a)) return out;
    if (isPlainObject(a.deckMastered)) {
        for (const [deck, when] of Object.entries(a.deckMastered)) {
            if (typeof when === 'string') out.deckMastered[deck] = when;
        }
    }
    out.bestSessionScore = percentOr0(a.bestSessionScore);
    return out;
}

/**
 * Spaced-repetition entries with sane types. Dates stay serializable here;
 * reviveSRData turns them into Date objects.
 * @param {unknown} data
 * @returns {object}
 */
function sanitizeSRData(data) {
    const out = {};
    if (!isPlainObject(data)) return out;
    for (const [key, e] of Object.entries(data)) {
        if (!key.includes('|||') || !isPlainObject(e)) continue;
        const entry = {
            repetitions: countOr0(e.repetitions),
            history: Array.isArray(e.history)
                ? e.history.filter((v) => typeof v === 'number' && v >= 0 && v <= 1)
                : [],
            confHistory: Array.isArray(e.confHistory)
                ? e.confHistory.map((c) => (Number.isInteger(c) && c >= 1 && c <= 3 ? c : null))
                : [],
        };
        if (Number.isInteger(e.step) && e.step >= 0 && e.step < SR_STEP_MINUTES.length) {
            entry.step = e.step;
        } else if (typeof e.interval === 'number' && Number.isFinite(e.interval)) {
            // Legacy SM-2 entry: reviveSRData maps the interval onto the ladder.
            entry.interval = e.interval;
        }
        const next = new Date(e.nextReview);
        // An unreadable date means "due now" rather than "never due".
        entry.nextReview = Number.isNaN(next.getTime()) ? new Date(0) : next;
        const last = e.lastReview ? new Date(e.lastReview) : null;
        if (last && !Number.isNaN(last.getTime())) entry.lastReview = last;
        out[key] = entry;
    }
    return out;
}

/**
 * Validate a parsed backup file. Decks go through the same card validation as
 * any import; journals and SR data are rebuilt from well-typed fields only.
 * @param {object} backup
 * @returns {{flashcardDecks: object, droppedDecks: number, spacedRepetitionData: object|null,
 *   lernstandHistory: Array|null, sessionHistory: Array|null, achievements: object|null,
 *   examDate: string|null}}
 */
function sanitizeBackup(backup) {
    const flashcardDecks = {};
    let droppedDecks = 0;
    for (const [name, deck] of Object.entries(backup.flashcardDecks || {})) {
        if (!isPlainObject(deck) || !Array.isArray(deck.cards)) {
            droppedDecks++;
            continue;
        }
        const deckCards = validateCards(deck.cards);
        if (deckCards.length === 0) {
            droppedDecks++;
            continue;
        }
        flashcardDecks[name] = isPlainObject(deck.meta)
            ? { cards: deckCards, meta: deck.meta }
            : { cards: deckCards };
    }
    return {
        flashcardDecks,
        droppedDecks,
        spacedRepetitionData: backup.spacedRepetitionData
            ? sanitizeSRData(backup.spacedRepetitionData)
            : null,
        lernstandHistory: backup.lernstandHistory
            ? sanitizeLernstandHistory(backup.lernstandHistory)
            : null,
        sessionHistory: backup.sessionHistory
            ? sanitizeSessionHistory(backup.sessionHistory)
            : null,
        achievements: backup.achievements ? sanitizeAchievements(backup.achievements) : null,
        examDate:
            typeof backup.examDate === 'string' && ISO_DAY_RE.test(backup.examDate)
                ? backup.examDate
                : null,
    };
}

/**
 * Handle backup file import (auto-detected from handleFileUpload)
 * @param {object} backup - Parsed backup JSON object
 */
async function handleBackupImport(backup) {
    const clean = sanitizeBackup(backup);
    const deckCount = Object.keys(clean.flashcardDecks).length;
    const srCount = clean.spacedRepetitionData ? Object.keys(clean.spacedRepetitionData).length : 0;
    const droppedNote =
        clean.droppedDecks > 0
            ? `\n\n${clean.droppedDecks} ungültige Decks werden übersprungen.`
            : '';

    const ok = await uiConfirm(
        `Backup erkannt!\n\n${deckCount} Decks und ${srCount} SR-Einträge werden wiederhergestellt.${droppedNote}\n\nAchtung: Vorhandene Daten werden überschrieben!`,
        { confirmText: 'Wiederherstellen', danger: true }
    );
    if (!ok) {
        fileInput.value = '';
        return;
    }

    try {
        // Write first, adopt in memory only once storage accepted it — a full
        // storage used to leave the app showing decks that were never saved.
        localStorage.setItem('flashcardDecks', JSON.stringify(clean.flashcardDecks));
        savedDecks = clean.flashcardDecks;

        if (clean.spacedRepetitionData) {
            localStorage.setItem(
                'spacedRepetitionData',
                JSON.stringify(clean.spacedRepetitionData)
            );
            spacedRepetitionData = clean.spacedRepetitionData;
            reviveSRData();
        }

        // Restore the progress journey (optional — older backups won't have it)
        if (clean.lernstandHistory) {
            lernstandHistory = clean.lernstandHistory;
            localStorage.setItem('lernstandHistory', JSON.stringify(lernstandHistory));
        }
        if (clean.sessionHistory) sessionHistory = clean.sessionHistory;
        if (clean.achievements) achievements = clean.achievements;
        saveProgressData();
        if (clean.examDate) {
            examDate = clean.examDate;
            localStorage.setItem('examDate', examDate);
        }
    } catch (error) {
        console.error('Error restoring backup (storage quota exceeded?):', error);
        showError('Speicher voll! Backup konnte nicht vollständig importiert werden.');
        fileInput.value = '';
        return;
    }

    displaySavedDecks();
    showMessage(`Backup importiert: ${deckCount} Decks, ${srCount} SR-Einträge.`);
    fileInput.value = '';
}

/**
 * Collapse cards that share the same question text, keeping the LAST occurrence.
 * A deck's SR/progress data is keyed by `deck|||question`, so two cards with the
 * same question would otherwise collide and share state. Treating a re-import as
 * "the new card replaces the old" (e.g. a typo fix) keeps that key unambiguous.
 * @param {Array<object>} cards
 * @returns {Array<object>} de-duplicated cards (last wins, original order kept)
 */
function dedupeCardsByQuestion(cards) {
    const byQuestion = new Map();
    for (const card of cards) {
        // Map.set keeps the first insertion position but updates the value, so
        // order is stable and the latest content wins.
        byQuestion.set(card.question, card);
    }
    return [...byQuestion.values()];
}

/**
 * @param {unknown} v
 * @returns {unknown} numbers and booleans as text, anything else as it is
 */
function asText(v) {
    return typeof v === 'number' || typeof v === 'boolean' ? String(v) : v;
}

/**
 * Hand-written decks hold numbers where the app works with text ("answer": 42,
 * "categories": [2024]), or one category without the brackets.
 * @param {object} card
 * @returns {object} a copy with text in every field that is shown or compared
 */
function tidyCard(card) {
    const tidy = { ...card };
    for (const field of ['question', 'answer', 'explanation']) {
        if (field in card) tidy[field] = asText(card[field]);
    }
    if (Array.isArray(card.options)) tidy.options = card.options.map((o) => asText(o));
    if (Array.isArray(card.correct)) tidy.correct = [...new Set(card.correct)];
    if (Array.isArray(card.pairs)) {
        tidy.pairs = card.pairs.map((p) =>
            isPlainObject(p) ? { ...p, left: asText(p.left), right: asText(p.right) } : p
        );
    }
    if ('categories' in card) {
        tidy.categories = [card.categories]
            .flat()
            .map((c) => asText(c))
            .filter((c) => typeof c === 'string' && c.trim() !== '');
    }
    return tidy;
}

/**
 * Validate card format - checks for required fields, then de-duplicates by
 * question text (last occurrence wins). A malformed card is left out; it never
 * costs the rest of the deck.
 * @param {Array<object>} cards - Array of card objects to validate
 * @returns {Array<object>} Array of valid, de-duplicated cards
 */
function validateCards(cards) {
    const candidates = cards.filter((card) => isPlainObject(card)).map((card) => tidyCard(card));
    const valid = candidates.filter((card) => {
        if (typeof card.question !== 'string' || card.question === '') return false;
        // Check identify format (at least one label; question is synthesized
        // from labels by foldIdentitySet before this runs). Media may be a safe
        // image source OR null/absent — a media-less card is kept as a
        // pool-only distractor (see isPoolOnlyIdentify). A present-but-unsafe
        // media (e.g. javascript:) is rejected.
        if (cardType(card) === 'identify') {
            const hasLabel =
                card.labels &&
                typeof card.labels === 'object' &&
                Object.values(card.labels).some(
                    (v) => typeof v === 'string' && v.trim().length > 0
                );
            const mediaOk =
                card.media === null || card.media === undefined || isSafeMediaSrc(card.media);
            return mediaOk && hasLabel;
        }
        // Check standard card format (question + answer)
        if (typeof card.answer === 'string' && card.answer !== '') {
            return true;
        }
        // Check matching format (question + pairs)
        if (
            Array.isArray(card.pairs) &&
            card.pairs.length >= 2 &&
            card.pairs.every(
                (p) =>
                    p &&
                    typeof p.right === 'string' &&
                    (p.left === null || p.left === undefined || typeof p.left === 'string')
            )
        ) {
            return true;
        }
        // Check multiple choice format (question + options + correct answers)
        if (
            Array.isArray(card.options) &&
            card.options.length > 0 &&
            card.options.every((option) => typeof option === 'string') &&
            Array.isArray(card.correct) &&
            card.correct.length > 0
        ) {
            // Validate that all correct indices are within bounds
            const allIndicesValid = card.correct.every(
                (idx) => Number.isInteger(idx) && idx >= 0 && idx < card.options.length
            );
            return allIndicesValid;
        }
        return false;
    });
    return dedupeCardsByQuestion(valid);
}

// ============================================================================
// Local Storage Management
// ============================================================================

/**
 * @param {string[]} deckNames - the decks of this round
 */
function updateAppTitle(deckNames) {
    if (deckNames.length === 1 && deckNames[0] === 'SR Buckets') {
        setHeader('Wiederholung', 'Wiederholung');
        return;
    }
    const title = decksTitle(deckNames);
    const titles = new Set(deckNames.map((name) => deckDisplayTitle(name)));
    setHeader(title, titles.size === 1 ? deckWords(deckNames[0]) : title);
}

/**
 * @param {string} title
 * @param {string} [words] - picks the deck sign next to the title; none without
 */
function setHeader(title, words = '') {
    appTitle.textContent = title;
    deckSignEl.replaceChildren(...(words ? [globalThis.symbols.deckIcon(words, 24)] : []));
}

/**
 * Everything that says what a deck is about, to choose its sign.
 * @param {string} deckName
 * @returns {string}
 */
function deckWords(deckName) {
    const meta = savedDecks[deckName]?.meta || {};
    return [deckDisplayTitle(deckName), deckName, meta.learningUnit].filter(Boolean).join(' ');
}

/**
 * What the student chose, in their words: the topic title (meta.name), not the
 * JSON file names inside a ZIP ("Lernkarten - beispiel-allgemeinwissen").
 * @param {string[]} deckNames
 * @returns {string}
 */
function decksTitle(deckNames) {
    const titles = [...new Set(deckNames.map((d) => deckDisplayTitle(d)))];
    return titles.length === 1 ? titles[0] : `${titles.length} Decks kombiniert`;
}

/**
 * Human-facing title of a saved deck: its topic name (meta.name) when present,
 * otherwise the deck (file) name.
 * @param {string} deckName
 * @returns {string}
 */
function deckDisplayTitle(deckName) {
    const meta = savedDecks[deckName]?.meta;
    const name = meta && typeof meta.name === 'string' ? meta.name.trim() : '';
    return name || deckName;
}

/**
 * Label for a single deck (one JSON file) in per-deck lists: the topic title,
 * plus the file name only when several files share that title (a ZIP with
 * parts) — so students see "WLAN Grundlagen", not "FU-IT10_LS4_WLAN_1".
 * @param {string} deckName
 * @returns {string}
 */
function deckLabel(deckName) {
    const title = deckDisplayTitle(deckName);
    if (title === deckName) return deckName;
    const siblings = Object.keys(savedDecks).filter((d) => deckDisplayTitle(d) === title);
    return siblings.length > 1 ? `${title} – ${deckName}` : title;
}

/**
 * Load saved decks from localStorage
 */
function loadSavedDecks() {
    try {
        savedDecks = tidyDecks(JSON.parse(localStorage.getItem('flashcardDecks') || '{}'));
    } catch (error) {
        console.error('Error loading saved decks:', error);
        savedDecks = {};
    }
}

/**
 * Decks saved by an older version may still hold values that import now tidies
 * up; a single one of them used to break the deck list on every visit.
 * @param {unknown} decks - what the storage holds
 * @returns {{[deckName: string]: {cards: object[], meta?: object}}}
 */
function tidyDecks(decks) {
    const tidy = {};
    for (const [name, deck] of Object.entries(isPlainObject(decks) ? decks : {})) {
        if (!isPlainObject(deck) || !Array.isArray(deck.cards)) continue;
        const deckCards = deck.cards.filter((c) => isPlainObject(c)).map((c) => tidyCard(c));
        tidy[name] = { ...deck, cards: deckCards };
    }
    return tidy;
}

/**
 * Save a deck to localStorage
 * @param {string} deckName - Name of the deck
 * @param {Array<object>} deckCards - Array of card objects
 * @param {object|null} [meta] - Optional deck metadata (name, subject, learningUnit, ...)
 * @returns {boolean} false when the storage is full; the version saved before stays
 */
function saveToLocalStorage(deckName, deckCards, meta = null) {
    const before = savedDecks[deckName];
    savedDecks[deckName] = meta ? { cards: deckCards, meta } : { cards: deckCards };
    if (!persistToStorage('flashcardDecks', JSON.stringify(savedDecks))) {
        if (before) savedDecks[deckName] = before;
        else delete savedDecks[deckName];
        return false;
    }
    if (before) carryProgressOver(deckName, before.cards, deckCards);
    return true;
}

const STORAGE_FULL = 'Speicher voll! Bitte lösche nicht benötigte Decks.';

/**
 * @param {number} given - cards in the file
 * @param {number} kept - cards that were imported
 * @returns {string} for the author of the deck; empty when all of them made it
 */
function skippedNote(given, kept) {
    const skipped = given - kept;
    if (skipped === 0) return '';
    const cardWord = skipped === 1 ? '1 Karte' : `${skipped} Karten`;
    return `${cardWord} ausgelassen (unvollständig oder doppelt).`;
}

/**
 * An update of a deck may reword a question, and the question is the key of a
 * card's progress. Where exactly one card with the same answers is left on both
 * sides, it is the same card and keeps its progress.
 * @param {string} deckName
 * @param {Array<object>} before - cards of the saved deck
 * @param {Array<object>} after - cards of the new version
 */
function carryProgressOver(deckName, before, after) {
    const moves = rewordedQuestions(before, after);
    if (moves.length === 0) return;
    for (const [from, to] of moves) {
        const oldKey = `${deckName}|||${from}`;
        const newKey = `${deckName}|||${to}`;
        if (!spacedRepetitionData[oldKey] || spacedRepetitionData[newKey]) continue;
        spacedRepetitionData[newKey] = spacedRepetitionData[oldKey];
        delete spacedRepetitionData[oldKey];
    }
    saveSpacedRepetitionData();
}

/**
 * Cards whose question the other version of the deck does not have.
 * @param {Array<object>} cards
 * @param {Array<object>} others
 * @returns {Map<string, string|null>} answers (as JSON) to question; null when
 *   several cards share the same answers
 */
function questionsMissingIn(cards, others) {
    const known = new Set(others.map((c) => c.question));
    const byContent = new Map();
    for (const { question, answer, options, correct, pairs, code } of cards) {
        if (known.has(question)) continue;
        const content = JSON.stringify([answer, options, correct, pairs, code]);
        byContent.set(content, byContent.has(content) ? null : question);
    }
    return byContent;
}

/**
 * Questions that were only reworded between two versions of a deck.
 * @param {Array<object>} before
 * @param {Array<object>} after
 * @returns {Array<[string, string]>} old and new question
 */
function rewordedQuestions(before, after) {
    const added = questionsMissingIn(after, before);
    return [...questionsMissingIn(before, after)]
        .map(([content, question]) => [question, added.get(content)])
        .filter(([from, to]) => from && to);
}

/**
 * localStorage.setItem wrapped to swallow quota/availability errors (private
 * mode, full storage) instead of throwing out of a UI handler. Callers that
 * need rollback (e.g. saveToLocalStorage) handle errors themselves; this is for
 * best-effort writes where a failure should warn, not crash the flow.
 * @param {string} key - Storage key
 * @param {string} value - Serialized value to store
 * @returns {boolean} true when the write succeeded
 */
function persistToStorage(key, value) {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch (error) {
        console.error(`Error writing "${key}" to localStorage (quota exceeded?):`, error);
        return false;
    }
}

/**
 * localStorage.getItem for a browser that forbids storage altogether (it throws
 * then, and the app would not even start).
 * @param {string} key
 * @returns {string|null}
 */
function readStorage(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

/**
 * The library link opens a new tab every time, so the app is often open twice.
 * Each tab keeps decks and progress in memory and saves them as a whole: without
 * this, an answer in the older tab put back everything the newer one had saved.
 */
function setupTabSync() {
    globalThis.addEventListener('storage', (e) => {
        // key null: the whole storage was cleared
        if (e.key === null || SYNCED_KEYS.has(e.key)) adoptStoredData();
    });
    // A phone freezes tabs in the background; the event above may never come.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') adoptStoredData();
    });
    globalThis.addEventListener('pageshow', (e) => {
        if (e.persisted) adoptStoredData();
    });
}

const SYNCED_KEYS = new Set([
    'flashcardDecks',
    'spacedRepetitionData',
    'sessionHistory',
    'lernstandHistory',
    'achievements',
    'examDate',
]);

/** Take over what another tab has saved. The running round goes on. */
function adoptStoredData() {
    // Storage full: the progress in memory is newer than the stored one.
    if (isProgressUnsaved) return;
    const decksBefore = JSON.stringify(savedDecks);
    loadSavedDecks();
    loadSpacedRepetitionData();
    loadProgressData();
    relinkRoundRecord();
    const pickerShown =
        !document.querySelector('#file-input-container').hidden &&
        !document.querySelector('#saved-decks-container').classList.contains('hidden');
    if (pickerShown && JSON.stringify(savedDecks) !== decksBefore) {
        loadDeckSelection();
        displaySavedDecks(deckSearchInput.value);
    }
}

/** The journals were read anew: find this round's two entries in them again. */
function relinkRoundRecord() {
    if (!roundRecord) return;
    const { sessionEntry, snapshotEntry } = roundRecord;
    roundRecord = {
        sessionEntry: sessionHistory.find((e) => e.endedAt === sessionEntry.endedAt) ?? null,
        snapshotEntry:
            lernstandHistory.findLast(
                (e) =>
                    snapshotEntry &&
                    e.date === snapshotEntry.date &&
                    e.attempted === snapshotEntry.attempted &&
                    e.overallPercent === snapshotEntry.overallPercent
            ) ?? null,
    };
}

// ============================================================================
// Deck Management UI
// ============================================================================

/**
 * Classify a card. Prefers an explicit `type` field (the only reliable signal
 * once the "identify" type exists), and falls back to shape-inference so every
 * legacy deck — which has no `type` — keeps classifying exactly as before.
 * @param {object} card
 * @returns {'mc'|'text'|'matching'|'identify'}
 */
function cardType(card) {
    if (card && typeof card.type === 'string') {
        switch (card.type.toLowerCase()) {
            case 'identify': {
                return 'identify';
            }
            case 'matching': {
                return 'matching';
            }
            case 'mc': {
                return 'mc';
            }
            case 'text':
            case 'freetext':
            case 'free_text': {
                return 'text';
            }
            // No default — unknown labels fall through to shape-inference.
        }
    }
    if (Array.isArray(card.pairs)) return 'matching';
    if (card.labels && typeof card.media === 'string') return 'identify';
    return Array.isArray(card.options) && Array.isArray(card.correct) ? 'mc' : 'text';
}

// ============================================================================
// "Identify" card type — associate a media item (a face) with its label(s)
// (a name), drawn from a pool of sibling entities. One card = one entity; the
// quiz modes (pick the name / pick the face / type the missing part / type the
// whole name) are chosen at display time and escalate in difficulty as the card
// sticks. See scripts/students-to-identify-deck.js for the authoring side and
// the design notes in the deck's `set` block.
// ============================================================================

/** Defaults for a deck's `set` block, merged under any authored overrides. */
const IDENTIFY_DEFAULTS = {
    prompt: 'Worum handelt es sich?',
    labelParts: ['name'],
    accept: 'anyPart', // full | allParts | anyPart
    // Difficulty ladder: recognition → cued recall → full free recall.
    // `recallPart` needs ≥2 label parts, so single-part decks skip it.
    modes: ['recall', 'recallPart', 'pickLabel', 'pickMedia'],
    distractors: 2,
    mediaKind: 'image',
};

/**
 * Guard a media source before it becomes an <img src>. Allowed are exactly the
 * sources the page's CSP (`img-src 'self' data:`) will actually load:
 *   - inline image data URIs (`data:image/...;base64,`)
 *   - same-origin relative image paths, e.g. `decks/media/berlin.webp`
 * Remote http(s) URLs are rejected — the CSP would block them (blank image),
 * and loading them would send every student's IP to a third party. Never
 * `javascript:` or any other scheme, and no `..` escapes out of the app.
 * @param {unknown} src
 * @returns {boolean}
 */
function isSafeMediaSrc(src) {
    if (typeof src !== 'string') return false;
    if (/^data:image\/[\d+.a-z-]+;base64,/i.test(src)) return true;
    return (
        /^[\w%./-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(src) &&
        !src.startsWith('/') &&
        !src.split('/').includes('..')
    );
}

/**
 * A "pool-only" identify card is a labelled entity with no usable media
 * (`media: null`, e.g. a classmate whose photo is missing). It can never be
 * quizzed — every mode needs the face — but its name still enriches the
 * distractor pool for the entities that do have a photo. Such cards are stored
 * (so the pool can reach them) but excluded from the quiz rotation and counts.
 * @param {object} card
 * @returns {boolean}
 */
function isPoolOnlyIdentify(card) {
    return cardType(card) === 'identify' && !isSafeMediaSrc(card.media);
}

/**
 * The canonical, human-facing label for an identify card: its `labelParts`
 * values joined in order (e.g. "David Adam"). Falls back to the pre-synthesized
 * `question` field, then to any `name` label.
 * @param {object} card
 * @param {object} [cfg] - resolved set config (defaults to card.identify)
 * @returns {string}
 */
function canonicalLabel(card, cfg = card.identify || IDENTIFY_DEFAULTS) {
    const parts = (cfg.labelParts || [])
        .map((p) => card.labels && card.labels[p])
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim());
    if (parts.length > 0) return parts.join(' ');
    if (typeof card.question === 'string' && card.question.trim()) return card.question.trim();
    return (card.labels && card.labels.name) || '';
}

/**
 * Build the set of accepted (normalized) free-text answers for `recall` mode
 * from the card's labels, the set's `accept` policy, and any per-card `accept`
 * override list (nicknames / alternate spellings).
 *   - full      → only the full label, parts in order
 *   - allParts  → all parts present (either ordering, for the common 2-part case)
 *   - anyPart   → any single part, or the full label
 * @param {object} card
 * @param {object} cfg - resolved set config
 * @returns {Set<string>} normalized accepted answers
 */
function acceptedAnswers(card, cfg) {
    const parts = (cfg.labelParts || [])
        .map((p) => card.labels && card.labels[p])
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim());
    const accepted = new Set();
    const full = parts.join(' ');
    if (full) accepted.add(normalizeAnswer(full));
    const policy = cfg.accept || 'anyPart';
    if (policy === 'anyPart') {
        for (const p of parts) accepted.add(normalizeAnswer(p));
    } else if (policy === 'allParts' && parts.length > 1) {
        accepted.add(normalizeAnswer([...parts].reverse().join(' ')));
    }
    if (Array.isArray(card.accept)) {
        for (const a of card.accept) {
            if (typeof a === 'string' && a.trim()) accepted.add(normalizeAnswer(a));
        }
    }
    return accepted;
}

/**
 * Split a card's labels for cued-recall (`recallPart`) mode: the student types
 * the FIRST present label part (e.g. the first name) while the remaining parts
 * (e.g. the last name) are revealed as a cue alongside the face. Returns null
 * when fewer than two parts are present (nothing to cue with), which is what
 * gates the mode off for single-part decks.
 * @param {object} card
 * @param {object} cfg - resolved set config
 * @returns {{answerKey:string, answer:string, cueParts:string[]}|null}
 */
function identifyRecallSplit(card, cfg = card.identify || IDENTIFY_DEFAULTS) {
    const present = (cfg.labelParts || [])
        .map((p) => ({ key: p, val: card.labels && card.labels[p] }))
        .filter((x) => typeof x.val === 'string' && x.val.trim().length > 0)
        .map((x) => ({ key: x.key, val: x.val.trim() }));
    if (present.length < 2) return null;
    const [answer, ...cue] = present;
    return { answerKey: answer.key, answer: answer.val, cueParts: cue.map((c) => c.val) };
}

/**
 * Accepted (normalized) answers for cued-recall mode: only the missing part
 * (e.g. the first name) — NOT the cue part, which was handed to the student —
 * plus the full label for anyone who types the whole name, plus any per-card
 * nickname overrides.
 * @param {object} card
 * @param {object} cfg - resolved set config
 * @param {{answer:string}|null} split - result of identifyRecallSplit
 * @returns {Set<string>} normalized accepted answers
 */
function recallPartAccepted(card, cfg, split) {
    const accepted = new Set();
    if (split && split.answer) accepted.add(normalizeAnswer(split.answer));
    const full = canonicalLabel(card, cfg);
    if (full) accepted.add(normalizeAnswer(full));
    if (Array.isArray(card.accept)) {
        for (const a of card.accept) {
            if (typeof a === 'string' && a.trim()) accepted.add(normalizeAnswer(a));
        }
    }
    return accepted;
}

/**
 * Fold a deck file's top-level `set` block onto each of its identify cards, and
 * synthesize the `question`/key from the labels. Non-identify cards (and files
 * without identify content) pass through untouched, so this is safe to run on
 * every imported deck. Runs at import time, before validateCards, so the enriched
 * cards are what gets stored in savedDecks.
 * @param {object} data - parsed deck file ({ meta?, set?, cards })
 * @returns {Array<object>} cards ready for validateCards
 */
function foldIdentitySet(data) {
    const cardsIn = Array.isArray(data && data.cards) ? data.cards : [];
    const setCfg = data && typeof data.set === 'object' && data.set ? data.set : {};
    return cardsIn.map((card) => {
        if (!isPlainObject(card) || cardType(card) !== 'identify') return card;
        const cfg = { ...IDENTIFY_DEFAULTS, ...setCfg };
        const enriched = { ...card, type: 'identify', identify: cfg };
        // Key/title = canonical label, so getCardKey/dedupe/browser all work
        // exactly like the other types (which key on `question`).
        if (!enriched.question) enriched.question = canonicalLabel(enriched, cfg);
        return enriched;
    });
}

/**
 * All identify cards belonging to the same roster as `card` (its `sourceDeck`),
 * excluding the card itself. This is the distractor pool. Reads from savedDecks
 * (the full roster) so distractors are available even in a short/filtered
 * session; falls back to the in-session `cards` list.
 * @param {object} card
 * @returns {Array<object>}
 */
function getIdentifyPool(card) {
    const deck = savedDecks[card.sourceDeck];
    const source = deck && Array.isArray(deck.cards) && deck.cards.length > 0 ? deck.cards : cards;
    const selfKey = card.question;
    return source.filter((c) => cardType(c) === 'identify' && c.question !== selfKey);
}

/**
 * Fisher-Yates shuffle (in place) returning the same array, mirroring the
 * shuffle used elsewhere for options/pairs.
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

/**
 * Sample up to `n` distractor cards from the pool, preferring ones that share a
 * category with the answer (harder, more useful discrimination) before falling
 * back to the rest of the pool.
 * @param {object} card - the answer card
 * @param {Array<object>} pool
 * @param {number} n
 * @param {(c: object) => boolean} [usable] - extra feasibility filter
 * @returns {Array<object>}
 */
function sampleDistractors(card, pool, n, usable = () => true) {
    const cats = new Set(card.categories || []);
    const candidates = pool.filter((c) => usable(c));
    const near = shuffleInPlace(
        candidates.filter((c) => (c.categories || []).some((x) => cats.has(x)))
    );
    const far = shuffleInPlace(candidates.filter((c) => !near.includes(c)));
    return [...near, ...far].slice(0, n);
}

/**
 * Choose which mode to show for an identify card, mastery-driven ("byMastery"):
 * new/shaky cards get recognition (pick the name / pick the face); once the card
 * is sticking it escalates to cued recall (type the first name given the last,
 * at SR step 2) and then full free-recall typing (step 3+). Where cued recall
 * isn't available (single-part labels), full recall keeps its step-2 entry.
 * Only modes that are enabled AND feasible for this card+pool are considered.
 * @param {object} card
 * @param {object} cfg - resolved set config
 * @param {Array<object>} pool - distractor pool
 * @returns {'recall'|'recallPart'|'pickLabel'|'pickMedia'}
 */
function pickIdentifyMode(card, cfg, pool) {
    const enabled = new Set(
        cfg.modes && cfg.modes.length > 0 ? cfg.modes : IDENTIFY_DEFAULTS.modes
    );
    const need = Math.max(1, cfg.distractors || 0);
    const mediaSiblings = pool.filter((c) => isSafeMediaSrc(c.media)).length;
    const feasible = {
        recall: enabled.has('recall'),
        // Cued recall (show last name, type first name). Enabling `recall`
        // implies it, so legacy decks get the intermediate step for free; it
        // still needs ≥2 present label parts (one to cue with, one to ask for).
        recallPart:
            (enabled.has('recallPart') || enabled.has('recall')) &&
            !!identifyRecallSplit(card, cfg),
        // pick-the-name needs enough sibling labels to fill the distractor slots
        pickLabel: enabled.has('pickLabel') && pool.length >= need,
        // pick-the-face needs this card AND enough siblings to have photos
        pickMedia: enabled.has('pickMedia') && isSafeMediaSrc(card.media) && mediaSiblings >= need,
    };
    const recognition = ['pickLabel', 'pickMedia'].filter((m) => feasible[m]);
    const data = spacedRepetitionData[getCardKey(card)];
    const step = data && Number.isFinite(data.step) ? data.step : 0;

    // Difficulty ramp: recognition (steps 0–1) → cued recall (step 2) → full
    // free recall (step 3+). Where cued recall isn't available (single-part
    // labels), full recall keeps its original step-2 entry point.
    if (feasible.recall && step >= (feasible.recallPart ? 3 : 2)) return 'recall';
    if (feasible.recallPart && step >= 2) return 'recallPart';
    if (recognition.length > 0) {
        // Alternate the two recognition directions across repetitions so both the
        // face→name and name→face bindings get exercised.
        const reps = data && Number.isFinite(data.repetitions) ? data.repetitions : 0;
        const idx =
            (reps + (recognition.length === 2 ? Math.floor(Math.random() * 2) : 0)) %
            recognition.length;
        return recognition[idx];
    }
    if (feasible.recallPart) return 'recallPart';
    if (feasible.recall) return 'recall';
    // Nothing feasible (e.g. a lone card with no siblings): fall back to recall,
    // which only needs the card itself.
    return 'recall';
}

/**
 * Group savedDecks into topics. A topic gathers all JSONs that share the same
 * meta.name (or, lacking meta, fall back to the deck name itself — so legacy
 * imports without meta render as standalone single-deck topics).
 * @returns {Map<string, {
 *   key: string,
 *   title: string,
 *   subtitle: string,
 *   decks: string[],
 *   totalCards: number,
 *   categories: Map<string, {mc: number, text: number, matching: number, identify: number}>,
 * }>}
 */
function buildTopics() {
    const topics = new Map();
    for (const deckName of Object.keys(savedDecks)) {
        const deck = savedDecks[deckName];
        const meta = (deck && deck.meta) || {};
        const key = (meta.name && String(meta.name).trim()) || deckName;
        let topic = topics.get(key);
        if (!topic) {
            const subtitleParts = [meta.subject, meta.learningUnit].filter(Boolean);
            topic = {
                key,
                title: key,
                subtitle: subtitleParts.join(', '),
                decks: [],
                totalCards: 0,
                categories: new Map(),
            };
            topics.set(key, topic);
        }
        topic.decks.push(deckName);
        for (const card of deck.cards || []) {
            // Pool-only identify cards (no photo) aren't quizzable, so they don't
            // count toward the topic totals or the per-type chips.
            if (isPoolOnlyIdentify(card)) continue;
            topic.totalCards++;
            const type = cardType(card);
            const cats =
                card.categories && card.categories.length > 0
                    ? card.categories
                    : ['__uncategorized__'];
            for (const cat of cats) {
                let agg = topic.categories.get(cat);
                if (!agg) {
                    agg = { mc: 0, text: 0, matching: 0, identify: 0 };
                    topic.categories.set(cat, agg);
                }
                agg[type]++;
            }
        }
    }
    return topics;
}

/**
 * Build a category chip for a given type: icon and number, e.g. 7 free-text
 * cards. Selected state is backed by the `deselectedChips` model (chips are on
 * by default), so it survives re-renders.
 * @param {'mc'|'text'|'matching'|'identify'} type
 * @param {number} count
 * @param {string} topicKey
 * @param {string} catName
 */
function makeTypeChip(type, count, topicKey, catName) {
    const { name, icon } = TYPE_INFO[type];
    const chip = document.createElement('button');
    chip.type = 'button';
    const selected = !deselectedChips.has(chipKey(topicKey, catName, type));
    chip.className = `type-chip${selected ? ' selected' : ''}`;
    chip.dataset.type = type;
    chip.dataset.topicKey = topicKey;
    chip.dataset.category = catName;
    chip.append(globalThis.symbols.typeIcon(icon, 17), String(count));
    chip.title = `${name}: an- oder abwählen`;
    chip.setAttribute('aria-label', `${count} ${name}`);
    chip.setAttribute('aria-pressed', String(selected));
    chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowSelected = !chip.classList.contains('selected');
        const key = chipKey(topicKey, catName, type);
        if (nowSelected) deselectedChips.delete(key);
        else deselectedChips.add(key);
        chip.classList.toggle('selected', nowSelected);
        chip.setAttribute('aria-pressed', String(nowSelected));
        updateStartButtonState();
    });
    return chip;
}

/**
 * Name the card-type icons once above the list, only those that occur.
 * @param {Iterable<object>} topics
 */
function renderTypeLegend(topics) {
    const legend = document.querySelector('#type-legend');
    const used = new Set();
    for (const topic of topics) for (const type of topicCardTypes(topic)) used.add(type);
    // With a single type there are no chips, so there is nothing to explain.
    legend.hidden = used.size < 2;
    legend.replaceChildren(
        ...Object.keys(TYPE_INFO)
            .filter((type) => used.has(type))
            .map((type) => {
                const entry = document.createElement('span');
                const { name, icon } = TYPE_INFO[type];
                entry.append(globalThis.symbols.typeIcon(icon, 17), name);
                return entry;
            })
    );
}

/**
 * Render the saved-deck list as topic accordions. Topics group JSONs by
 * meta.name (with deck-name fallback for legacy imports). Inside each topic,
 * categories are aggregated across all underlying decks; per-category
 * MC and Text type chips toggle independently.
 * @param {string} searchTerm - Filters topics by title, subtitle, deck, or category match.
 * @param {string[]} preselectDeckNames - Deck names whose containing topic should start checked.
 */
function displaySavedDecks(searchTerm = '', preselectDeckNames = []) {
    renderMenuSummary();
    const savedDecksDiv = document.querySelector('#saved-decks');
    savedDecksDiv.innerHTML = '';

    const topics = buildTopics();
    // Drives the first-visit layout (empty state + big drop zone) versus the
    // returning layout (deck list first, importing as a side action).
    document.body.classList.toggle('has-decks', topics.size > 0);
    if (topics.size === 0) {
        updateStartButtonState();
        return;
    }

    // The search box only earns its space once the list gets long, and
    // "Alle"/"Keine" once there is more than the deck's own checkbox.
    renderTypeLegend(topics.values());
    document.querySelector('.deck-search-container').hidden = topics.size < 4 && !searchTerm;
    document.querySelector('.select-actions').hidden = topics.size < 2;

    const preselectSet = new Set(preselectDeckNames);
    const lowerSearch = (searchTerm || '').trim().toLowerCase();

    const matching = [...topics.values()].filter((t) => {
        if (!lowerSearch) return true;
        if (t.title.toLowerCase().includes(lowerSearch)) return true;
        if (t.subtitle.toLowerCase().includes(lowerSearch)) return true;
        for (const deck of t.decks) {
            if (deck.toLowerCase().includes(lowerSearch)) return true;
        }
        for (const catName of t.categories.keys()) {
            if (catName !== '__uncategorized__' && catName.toLowerCase().includes(lowerSearch))
                return true;
        }
        return false;
    });

    if (matching.length === 0 && lowerSearch) {
        const noResultsMessage = document.createElement('p');
        noResultsMessage.className = 'deck-list-empty';
        noResultsMessage.textContent = `Keine Decks zu „${searchTerm.trim()}“ gefunden.`;
        savedDecksDiv.append(noResultsMessage);
        updateStartButtonState();
        return;
    }

    matching.sort((a, b) => a.title.localeCompare(b.title, 'de'));

    // Seed the selection model for any just-imported topics so their checkboxes
    // render checked (the model, not the DOM, is the source of truth). The new
    // deck replaces the remembered selection — right after an import that is
    // what the student wants to study, not a mix with yesterday's deck.
    if (
        preselectSet.size > 0 &&
        [...topics.values()].some((t) => t.decks.some((d) => preselectSet.has(d)))
    ) {
        selectedCategories.clear();
    }
    for (const topic of topics.values()) {
        if (topic.decks.some((d) => preselectSet.has(d))) {
            for (const catName of topic.categories.keys()) {
                selectedCategories.add(catKey(topic.key, catName));
            }
            // Just-imported topics start expanded.
            expandedTopics.add(topic.key);
        }
    }

    // With a single deck there is nothing to look for: its topics are open.
    if (topics.size === 1 && !openedSingleTopic) {
        openedSingleTopic = true;
        expandedTopics.add([...topics.keys()][0]);
    }

    let firstPreselected = null;
    for (const topic of matching) {
        const folder = buildTopicFolder(topic);
        if (!firstPreselected && topic.decks.some((d) => preselectSet.has(d))) {
            firstPreselected = folder;
        }
        savedDecksDiv.append(folder);
    }

    // After an import the new topic can sit anywhere in the alphabetical list —
    // on a phone usually below the fold. Bring it into view.
    if (firstPreselected) {
        requestAnimationFrame(() =>
            firstPreselected.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        );
    }

    // Type chips render selected by default (all types included); per-category
    // toggling happens in the expanded deck view.
    updateStartButtonState();
}

/**
 * The card types present in a topic (across all its categories).
 * @param {{categories: Map<string, object>}} topic
 * @returns {Set<'mc'|'text'|'matching'|'identify'>}
 */
function topicCardTypes(topic) {
    const types = new Set();
    for (const counts of topic.categories.values()) {
        for (const t of ['mc', 'text', 'matching', 'identify']) {
            if ((counts[t] || 0) > 0) types.add(t);
        }
    }
    return types;
}

/**
 * Build one collapsible topic folder: tick box, sign, title with how its cards
 * sit, and behind it the topics (categories) with their card types.
 * @param {object} topic
 * @returns {HTMLElement}
 */
function buildTopicFolder(topic) {
    const { icon, deckIcon } = globalThis.symbols;
    const folder = document.createElement('div');
    folder.className = 'topic-folder';
    folder.dataset.topicKey = topic.key;
    const isExpanded = expandedTopics.has(topic.key);
    folder.classList.toggle('expanded', isExpanded);

    const header = document.createElement('div');
    header.className = 'topic-header';

    const checkWrap = document.createElement('label');
    checkWrap.className = 'topic-check';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'topic-checkbox';
    checkbox.dataset.topicKey = topic.key;
    checkbox.setAttribute('aria-label', `${topic.title} auswählen`);
    const catNames = [...topic.categories.keys()];
    const selCatCount = catNames.filter((c) => selectedCategories.has(catKey(topic.key, c))).length;
    checkbox.checked = selCatCount > 0 && selCatCount === catNames.length;
    checkbox.indeterminate = selCatCount > 0 && selCatCount < catNames.length;
    checkbox.addEventListener('change', () => {
        onTopicCheckboxChange(topic.key, checkbox.checked);
        updateStartButtonState();
    });
    checkWrap.append(checkbox);

    const panelId = `topic-panel-${++topicPanelSeq}`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'topic-toggle';
    toggle.setAttribute('aria-expanded', String(isExpanded));
    toggle.setAttribute('aria-controls', panelId);

    const titleBlock = document.createElement('span');
    titleBlock.className = 'topic-title-block';
    const titleEl = document.createElement('span');
    titleEl.className = 'topic-title';
    titleEl.textContent = topic.title;
    titleBlock.append(titleEl);

    const count = countLevels(cardKeysOf(topic.decks));
    const metaEl = document.createElement('span');
    metaEl.className = 'topic-subtitle';
    if (count.fresh === count.total) {
        metaEl.textContent = `${formatCardCount(count.total)}, noch neu`;
    } else {
        const bar = document.createElement('span');
        bar.className = 'level-bar';
        drawLevelBar(bar, count);
        titleBlock.append(bar);
        metaEl.textContent = `${count.levels[3]} von ${count.total} sitzen`;
    }
    titleBlock.append(metaEl);

    const chevron = document.createElement('span');
    chevron.className = 'deck-chevron';
    chevron.append(icon('down', 20));
    toggle.append(deckIcon(deckWords(topic.decks[0]), 34), titleBlock, chevron);

    toggle.addEventListener('click', () => {
        const open = folder.classList.toggle('expanded');
        toggle.setAttribute('aria-expanded', String(open));
        if (open) expandedTopics.add(topic.key);
        else expandedTopics.delete(topic.key);
    });

    header.append(checkWrap, toggle);
    folder.append(header);

    const catsContainer = document.createElement('div');
    catsContainer.className = 'topic-categories';
    catsContainer.id = panelId;

    const sortedCategories = [...topic.categories.entries()].toSorted((a, b) => {
        if (a[0] === '__uncategorized__') return 1;
        if (b[0] === '__uncategorized__') return -1;
        return a[0].localeCompare(b[0], 'de');
    });

    // Chips choose between card types, so a deck with one type needs none.
    const hasChips = topicCardTypes(topic).size > 1;

    for (const [catName, counts] of sortedCategories) {
        const row = document.createElement('div');
        row.className = 'category-row';
        row.dataset.topicKey = topic.key;
        row.dataset.category = catName;

        const catCheckbox = document.createElement('input');
        catCheckbox.type = 'checkbox';
        catCheckbox.className = 'category-checkbox';
        catCheckbox.dataset.topicKey = topic.key;
        catCheckbox.dataset.category = catName;
        catCheckbox.checked = selectedCategories.has(catKey(topic.key, catName));
        catCheckbox.addEventListener('change', () => {
            const key = catKey(topic.key, catName);
            if (catCheckbox.checked) selectedCategories.add(key);
            else selectedCategories.delete(key);
            onCategoryCheckboxChange(topic.key);
            updateStartButtonState();
        });

        const labelEl = document.createElement('label');
        labelEl.className = 'category-label';
        const nameEl = document.createElement('span');
        nameEl.className = 'category-name';
        nameEl.textContent = catName === '__uncategorized__' ? 'Allgemein' : catName;
        labelEl.append(catCheckbox, nameEl);

        const types = Object.keys(TYPE_INFO).filter((type) => counts[type] > 0);
        const countEl = document.createElement('span');
        countEl.className = 'category-count';
        countEl.textContent = String(types.reduce((sum, type) => sum + counts[type], 0));
        row.append(labelEl, countEl);
        if (hasChips) {
            const chips = document.createElement('span');
            chips.className = 'type-chips';
            for (const type of types) {
                chips.append(makeTypeChip(type, counts[type], topic.key, catName));
            }
            row.append(chips);
        }
        catsContainer.append(row);
    }

    const tools = document.createElement('div');
    tools.className = 'topic-tools';
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'link-btn';
    deleteButton.append(icon('trash', 18), 'Deck löschen');
    deleteButton.addEventListener('click', () => deleteSavedTopic(topic));
    tools.append(deleteButton);
    catsContainer.append(tools);

    folder.append(catsContainer);
    return folder;
}

/**
 * Topic-level checkbox toggles: cascades to all category checkboxes in the topic
 * (both the model and the visible DOM). Type chip selection is intentionally
 * preserved across topic check/uncheck.
 * @param {string} topicKey
 * @param {boolean} checked
 */
function onTopicCheckboxChange(topicKey, checked) {
    const escaped = CSS.escape(topicKey);
    const catCheckboxes = document.querySelectorAll(
        `.category-checkbox[data-topic-key="${escaped}"]`
    );
    for (const cb of catCheckboxes) {
        cb.checked = checked;
        const key = catKey(topicKey, cb.dataset.category);
        if (checked) selectedCategories.add(key);
        else selectedCategories.delete(key);
    }
}

/**
 * Category checkbox change: derives parent topic checkbox state (off / indeterminate / on).
 * @param {string} topicKey
 */
function onCategoryCheckboxChange(topicKey) {
    const escaped = CSS.escape(topicKey);
    const catCheckboxes = document.querySelectorAll(
        `.category-checkbox[data-topic-key="${escaped}"]`
    );
    if (catCheckboxes.length === 0) return;

    const topicCb = document.querySelector(`.topic-checkbox[data-topic-key="${escaped}"]`);
    if (!topicCb) return;

    const checkedCount = [...catCheckboxes].filter((cb) => cb.checked).length;
    if (checkedCount === 0) {
        topicCb.checked = false;
        topicCb.indeterminate = false;
    } else if (checkedCount === catCheckboxes.length) {
        topicCb.checked = true;
        topicCb.indeterminate = false;
    } else {
        topicCb.checked = false;
        topicCb.indeterminate = true;
    }
}

/**
 * Update the enabled state of the start button based on the topic/category/type tree.
 */
function updateStartButtonState() {
    // Every selection change ends here, so this is also where it is remembered.
    saveDeckSelection();
    let count = 0;
    for (const [deckName, perCategory] of getSelectedFilters()) {
        count += filterCards(savedDecks[deckName]?.cards || [], perCategory).length;
    }
    startSelectedDecksBtn.disabled = count === 0;
    readModeBtn.disabled = count === 0;
    // Say what will happen: "▶ 28 Karten lernen" — or what is missing.
    const cardWord = count === 1 ? 'Karte' : 'Karten';
    startSelectedDecksBtn.textContent =
        count === 0 ? 'Deck auswählen' : `${count} ${cardWord} lernen`;
}

const DECK_SELECTION_KEY = 'deckSelection';

/**
 * Remember the deck/category/type selection, so a returning student finds the
 * start bar ready ("▶ 28 Karten lernen") instead of an empty selection.
 */
function saveDeckSelection() {
    persistToStorage(
        DECK_SELECTION_KEY,
        JSON.stringify({ categories: [...selectedCategories], chipsOff: [...deselectedChips] })
    );
}

/** Restore the remembered selection (unknown keys are harmless and ignored). */
function loadDeckSelection() {
    try {
        const raw = JSON.parse(localStorage.getItem(DECK_SELECTION_KEY) || 'null');
        if (!isPlainObject(raw)) return;
        const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
        selectedCategories = new Set(strings(raw.categories));
        deselectedChips = new Set(strings(raw.chipsOff));
    } catch {
        // Corrupt entry: start with an empty selection.
    }
}

/**
 * Read the current UI selection and produce a per-deck filter.
 * The type allow-list is tracked **per category** (not per topic), so e.g.
 * "MC of category A + Text of category B" filters precisely those cards.
 * @returns {Map<string, Map<string, Set<'mc'|'text'>>>}
 *   deckName → (catName → set of allowed types). Empty Map = nothing selected.
 */
function getSelectedFilters() {
    const result = new Map();
    const topics = buildTopics();
    for (const topic of topics.values()) {
        const perCategory = new Map();
        // Chips are only shown for mixed-type topics; elsewhere a remembered
        // "off" chip must not keep filtering invisibly.
        const chipsShown = topicCardTypes(topic).size > 1;
        for (const [catName, counts] of topic.categories.entries()) {
            if (!selectedCategories.has(catKey(topic.key, catName))) continue;
            const types = new Set();
            for (const ty of ['mc', 'text', 'matching', 'identify']) {
                if (
                    (counts[ty] || 0) > 0 &&
                    (!chipsShown || !deselectedChips.has(chipKey(topic.key, catName, ty)))
                ) {
                    types.add(ty);
                }
            }
            if (types.size === 0) continue;
            perCategory.set(catName, types);
        }
        if (perCategory.size === 0) continue;
        for (const deckName of topic.decks) {
            result.set(deckName, perCategory);
        }
    }
    return result;
}

/**
 * Filter a deck's cards by a per-category type allow-list.
 * A card passes iff at least one of its categories is selected AND that
 * category's allow-list contains the card's type.
 * @param {Array<object>} cards
 * @param {Map<string, Set<'mc'|'text'>>} perCategory
 */
function filterCards(cards, perCategory) {
    if (!perCategory || perCategory.size === 0) return [];
    return cards.filter((card) => {
        // Pool-only identify cards (no photo) never enter the quiz rotation.
        if (isPoolOnlyIdentify(card)) return false;
        const t = cardType(card);
        const cardCats =
            card.categories && card.categories.length > 0 ? card.categories : ['__uncategorized__'];
        return cardCats.some((c) => {
            const allowed = perCategory.get(c);
            return allowed && allowed.has(t);
        });
    });
}

/**
 * Start quiz with the current selection (topics → categories → types).
 */
function startSelectedDecks() {
    // Lesemodus: open book view instead of quiz
    if (studyMode === 'read-through') {
        startBookViewFromDecks();
        return;
    }

    const selectedPerDeck = getSelectedFilters();
    if (selectedPerDeck.size === 0) return;

    const selectedDeckNames = [...selectedPerDeck.keys()];
    activeDecks = selectedDeckNames;

    updateAppTitle(selectedDeckNames);

    let mergedCards = [];
    for (const [deckName, filter] of selectedPerDeck.entries()) {
        if (savedDecks[deckName]) {
            const filtered = filterCards(savedDecks[deckName].cards, filter);
            const cardsWithSource = filtered.map((card) => ({
                ...card,
                sourceDeck: deckName,
            }));
            mergedCards = [...mergedCards, ...cardsWithSource];
        }
    }

    if (mergedCards.length === 0) return;

    resetDeckStats(selectedDeckNames, selectedPerDeck);

    initializeQuiz(mergedCards);
}

/**
 * Reset deck statistics for the given deck names
 * @param {Array<string>} deckNames - Names of decks to reset stats for
 * @param {Map<string, {categories: Set<string>, types: Set<'mc'|'text'>}>} [selectedPerDeck] - Filters per deck
 */
function resetDeckStats(deckNames, selectedPerDeck) {
    deckStats = {};
    for (const deckName of deckNames) {
        const allCards = savedDecks[deckName].cards;
        // Exclude pool-only identify cards (no photo) — they are distractors,
        // not questions, so they must not inflate the deck total.
        let total = allCards.filter((c) => !isPoolOnlyIdentify(c)).length;
        if (selectedPerDeck && selectedPerDeck.has(deckName)) {
            total = filterCards(allCards, selectedPerDeck.get(deckName)).length;
        }
        deckStats[deckName] = {
            correct: 0,
            incorrect: 0,
            total: total,
        };
    }
}

/**
 * Select all visible topic and category checkboxes (chips remain in their
 * current state). Updates both the model and the DOM.
 */
function selectAllDecks() {
    for (const cb of document.querySelectorAll('.topic-checkbox')) {
        cb.checked = true;
        cb.indeterminate = false;
    }
    for (const cb of document.querySelectorAll('.category-checkbox')) {
        cb.checked = true;
        selectedCategories.add(catKey(cb.dataset.topicKey, cb.dataset.category));
    }
    updateStartButtonState();
}

/**
 * Deselect all visible topic and category checkboxes (chips remain in their
 * current state). Updates both the model and the DOM.
 */
function deselectAllDecks() {
    for (const cb of document.querySelectorAll('.topic-checkbox')) {
        cb.checked = false;
        cb.indeterminate = false;
    }
    for (const cb of document.querySelectorAll('.category-checkbox')) {
        cb.checked = false;
        selectedCategories.delete(catKey(cb.dataset.topicKey, cb.dataset.category));
    }
    updateStartButtonState();
}

/**
 * Delete a saved deck from localStorage
 * @param {string} deckName - Name of the deck to delete
 */
async function deleteSavedDeck(deckName) {
    const ok = await uiConfirm(`Möchtest du das Deck „${deckLabel(deckName)}“ wirklich löschen?`, {
        confirmText: 'Löschen',
        danger: true,
    });
    if (!ok) return;

    delete savedDecks[deckName];
    persistToStorage('flashcardDecks', JSON.stringify(savedDecks));

    displaySavedDecks(deckSearchInput.value);
}

/**
 * Delete everything grouped under one title. For the student this is one deck,
 * also when the library stores it as several files (cards.js calls those files
 * decks and the group a topic; on screen "Thema" always means a category).
 * @param {{title: string, decks: string[]}} topic
 */
async function deleteSavedTopic(topic) {
    if (!topic || !Array.isArray(topic.decks) || topic.decks.length === 0) return;
    if (topic.decks.length === 1) {
        await deleteSavedDeck(topic.decks[0]);
        return;
    }
    const msg = `Möchtest du das Deck „${topic.title}“ wirklich löschen?`;
    const ok = await uiConfirm(msg, { confirmText: 'Löschen', danger: true });
    if (!ok) return;
    for (const deckName of topic.decks) {
        delete savedDecks[deckName];
    }
    persistToStorage('flashcardDecks', JSON.stringify(savedDecks));
    displaySavedDecks(deckSearchInput.value);
}

// ============================================================================
// Quiz Logic
// ============================================================================

/**
 * Initialize quiz with the given cards
 * @param {Array<object>} loadedCards - Cards to use in the quiz
 */
function initializeQuiz(loadedCards) {
    // Reset the quiz state. Pool-only identify cards (no photo) are dropped here
    // as the universal chokepoint — every session entry point funnels through
    // initializeQuiz — so they only ever serve as distractors, never questions.
    cards = loadedCards.filter((card) => !isPoolOnlyIdentify(card));
    currentCardIndex = 0;
    correctCount = 0;
    incorrectCount = 0;
    answeredCards = Array.from({ length: cards.length }).fill(null);

    // Check if this is from SR buckets
    const isFromSRBuckets = activeDecks.length === 1 && activeDecks[0] === 'SR Buckets';

    // Shuffle, then order by review urgency so even a short session is spent
    // where it matters most (bucket order is preserved, so skip it there).
    // The round-start note is rewritten there; a bucket session has none, so
    // a note left from an earlier, unanswered session must not linger.
    sessionNoteEl.hidden = true;
    if (!isFromSRBuckets) {
        shuffleArray(cards);
        orderCardsForReview();
    }

    // Clear undo stack and session calibration for new quiz
    undoStack = [];
    undoBtn.disabled = true;
    sessionCalibration = [];
    roundRecord = null;
    achievementsBeforeResults = null;

    // Remember the starting Lernstand so the completion screen can show the gain
    rememberRoundStart();

    // Show the app content
    dismissToasts();
    document.querySelector('#file-input-container').hidden = true;
    appContent.classList.remove('hidden');
    // The results of the round before took the card's place.
    feedbackElement.classList.add('hidden');
    cardContainer.classList.remove('hidden');

    // First session with keyboard and mouse: point at the shortcuts once — not
    // now, while the first question comes in, but on the first calm answer side
    // (see showAnswer).
    const hasFinePointer = Boolean(
        globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches
    );
    keyboardHintDue = hasFinePointer && !readStorage('keyboardHintsShown');

    // Update UI
    updateStatistics();
    showCurrentCard();
}

/**
 * Order the session for spaced-repetition mode. Nothing is excluded — students
 * cram whole decks repeatedly before an exam — but the order puts review time
 * where it pays off most:
 *   1. due cards (nextReview reached), weakest knowledge first
 *   2. cards never seen before
 *   3. not-yet-due cards, soonest due first
 * Ties keep the previous shuffle order (Array.sort is stable).
 */
function orderCardsForReview() {
    const now = new Date();
    const rankOf = (card) => {
        const data = spacedRepetitionData[getCardKey(card)];
        if (!data?.history?.length) return { group: 1, value: 0 };
        if (data.nextReview <= now) return { group: 0, value: cardKnowledge(data) };
        return { group: 2, value: data.nextReview.getTime() };
    };
    const ranked = cards.map((card) => ({ card, rank: rankOf(card) }));
    ranked.sort((a, b) => a.rank.group - b.rank.group || a.rank.value - b.rank.value);
    cards = ranked.map((r) => r.card);

    // Tell the student what this session looks like: a quiet line in the
    // progress bar (a toast would compete with the first question). Only the
    // order is said, never when a card is due.
    const againCount = ranked.filter((r) => r.rank.group === 0).length;
    const newCount = ranked.filter((r) => r.rank.group === 1).length;
    const first = againCount + newCount;
    sessionNoteEl.hidden = first === 0 || first === cards.length;
    if (sessionNoteEl.hidden) return;
    const again =
        againCount === 1 ? 'eine Karte zum Wiederholen' : `${againCount} Karten zum Wiederholen`;
    const fresh = newCount === 1 ? 'eine neue' : `${newCount} neue`;
    // A count of zero says nothing, so it is left out.
    let text = again;
    if (againCount === 0) text = `${fresh} ${newCount === 1 ? 'Karte' : 'Karten'}`;
    else if (newCount > 0) text = `${again} und ${fresh}`;
    sessionNoteEl.textContent = `Zuerst ${text}, dann der Rest.`;
}

/** Where this round started, for "vorher 64 %" and "12 mehr als vor der Runde". */
function rememberRoundStart() {
    sessionStartLernstand = computeDeckKnowledge(activeDecks.filter((d) => savedDecks[d])).percent;
    sessionStartSitting = countLevels(cards.map((c) => getCardKey(c))).levels[3];
}

/**
 * Shuffle the current cards array
 */
function shuffleCards() {
    shuffleArray(cards);
}

/**
 * Fisher-Yates shuffle algorithm - shuffles array in place
 * @param {Array} array - Array to shuffle
 */
function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

// ============================================================================
// Card Display
// ============================================================================

/**
 * Display the current card or show feedback if quiz is complete
 */
function showCurrentCard() {
    if (currentCardIndex >= cards.length) {
        flipCard.classList.remove('fly-away');
        showFeedback();
        return;
    }

    isAnswered = false;
    selectedOptionIndices = []; // Reset selected options
    matchingPairs = []; // Reset matching state
    selectedLeftIndex = null;
    selectedRightIndex = null;
    shuffledRightItems = [];
    leftItemEls = [];
    rightItemEls = [];
    unpairedLeftOrder = [];
    unpairedRightOrder = [];
    rightRequiredCount = [];
    leftRequiredCount = [];
    matchingRequiredCount = 0;
    isMultiRight = false;
    isMultiLeft = false;
    isMultiCard = false;
    identifyState = null;
    const card = cards[currentCardIndex];

    // Only a card that was turned makes room for the next one; the first card
    // and an undo from the results are simply there.
    const wasTurned = flipCard.classList.contains('flipped');
    flipCard.classList.remove('flipped', 'fly-away');
    updateCardContent(card);
    fitCard(visibleCardContent());
    if (wasTurned) {
        flipCard.classList.add('next-up');
        setTimeout(() => flipCard.classList.remove('next-up'), 260);
    }
}

/**
 * The scrolling part of the side that is up.
 * @returns {HTMLElement}
 */
function visibleCardContent() {
    const side = flipCard.classList.contains('flipped') ? '.card-back' : '.card-front';
    return flipCard.querySelector(`${side} .card-content`);
}

/**
 * Make a long card fit the window before it has to scroll: put code next to
 * the answers (the back follows the front, so the code stays where it was),
 * then tighten it in two steps.
 * @param {HTMLElement} content - .card-content of one side
 */
function fitCard(content) {
    const isBack = flipCard.classList.contains('flipped');
    const tooLong = () => content.scrollHeight > content.clientHeight + 1;
    const code = content.querySelector('.card-code');
    const fitsBeside = () => {
        content.classList.add('beside');
        if (code.scrollWidth <= code.clientWidth + 1) return;
        content.classList.remove('beside');
    };
    const front = flipCard.querySelector('.card-front .card-content');
    const follows = isBack && front.classList.contains('beside');
    const canSplit =
        !code.classList.contains('hidden') &&
        Boolean(content.querySelector('.options-container:not(.hidden)')) &&
        content.clientWidth >= 700;

    content.classList.remove('beside', 'snug', 'tight');
    if (canSplit && (follows || (!isBack && tooLong()))) fitsBeside();
    for (const step of ['snug', 'tight']) {
        if (!tooLong()) return;
        content.classList.add(step);
    }
    if (canSplit && tooLong()) fitsBeside();
}

/**
 * Toggle a multiple-choice option's checked state and keep selectedOptionIndices in sync.
 * @param {HTMLInputElement} checkbox
 * @param {HTMLElement} optionItem
 * @param {number[]} selectedOptionIndices
 * @param {number} originalIndex
 */
function toggleOption(checkbox, optionItem, selectedOptionIndices, originalIndex) {
    checkbox.checked = !checkbox.checked;
    syncOptionSelection(checkbox, optionItem, selectedOptionIndices, originalIndex);
}

/**
 * Sync visual + selectedOptionIndices state to match checkbox.checked
 * (used when the checkbox/label was toggled natively).
 * @param {HTMLInputElement} checkbox
 * @param {HTMLElement} optionItem
 * @param {number[]} selectedOptionIndices
 * @param {number} originalIndex
 */
function syncOptionSelection(checkbox, optionItem, selectedOptionIndices, originalIndex) {
    optionItem.classList.toggle('selected', checkbox.checked);
    optionItem.setAttribute('aria-checked', String(checkbox.checked));
    if (checkbox.checked) {
        if (!selectedOptionIndices.includes(originalIndex)) {
            selectedOptionIndices.push(originalIndex);
        }
    } else {
        const indexToRemove = selectedOptionIndices.indexOf(originalIndex);
        if (indexToRemove !== -1) {
            selectedOptionIndices.splice(indexToRemove, 1);
        }
    }
}

// ============================================================================
// Matching Handlers
// ============================================================================

/**
 * Order a component's pairs so consecutive rows share a left or right item.
 * Greedy chain: start at a leaf edge, keep extending via the same left
 * (preferring rights with the fewest remaining links, so shared items land at
 * run boundaries), then via the same right. Perfect contiguity is impossible
 * for some pair graphs (cycles); buildPairGroup tolerates any leftover splits.
 * @param {Array<[number, number]>} compPairs - pairs of one connected component
 * @returns {Array<[number, number]>} the same pairs in display-row order
 */
function orderComponentPairs(compPairs) {
    const remaining = [...compPairs];
    const degree = new Map();
    for (const [l, r] of remaining) {
        degree.set(`L${l}`, (degree.get(`L${l}`) ?? 0) + 1);
        degree.set(`R${r}`, (degree.get(`R${r}`) ?? 0) + 1);
    }
    const pickBest = (candidates, degKey) => {
        let best = -1;
        let bestDeg = Number.POSITIVE_INFINITY;
        for (const i of candidates) {
            const d = degree.get(degKey(remaining[i]));
            if (d < bestDeg) {
                bestDeg = d;
                best = i;
            }
        }
        return best;
    };
    const rows = [];
    while (remaining.length > 0) {
        let idx = -1;
        if (rows.length > 0) {
            const [prevL, prevR] = rows.at(-1);
            const sameLeft = [];
            const sameRight = [];
            for (const [i, [l, r]] of remaining.entries()) {
                if (l === prevL) sameLeft.push(i);
                else if (r === prevR) sameRight.push(i);
            }
            if (sameLeft.length > 0) idx = pickBest(sameLeft, ([, r]) => `R${r}`);
            else if (sameRight.length > 0) idx = pickBest(sameRight, ([l]) => `L${l}`);
        }
        if (idx === -1) {
            // Start a new chain at a leaf edge when possible
            idx = remaining.findIndex(
                ([l, r]) => degree.get(`L${l}`) === 1 || degree.get(`R${r}`) === 1
            );
            if (idx === -1) idx = 0;
        }
        const [pair] = remaining.splice(idx, 1);
        degree.set(`L${pair[0]}`, degree.get(`L${pair[0]}`) - 1);
        degree.set(`R${pair[1]}`, degree.get(`R${pair[1]}`) - 1);
        rows.push(pair);
    }
    return rows;
}

/**
 * Build one paired group: a 3-column grid (left | unlink | right) with one row
 * per pair. Consecutive rows sharing an item are rendered as a single pill
 * spanning that run, so spans are derived from actual adjacency and pills can
 * never receive overlapping grid areas.
 * @param {Array<[number, number]>} rows - ordered [leftIndex, shuffledRightIndex] pairs
 * @returns {HTMLElement}
 */
function buildPairGroup(rows) {
    const group = document.createElement('div');
    group.className = 'matching-paired-group';

    const appendRuns = (getKey, getText, column, side) => {
        let runStart = 0;
        for (let i = 1; i <= rows.length; i++) {
            if (i < rows.length && getKey(rows[i]) === getKey(rows[runStart])) continue;
            const span = i - runStart;
            const el = document.createElement('div');
            el.className = `matching-item paired match-${side}`;
            el.textContent = getText(rows[runStart]);
            el.style.gridColumn = column;
            el.style.gridRow = `${runStart + 1} / span ${span}`;
            group.append(el);
            runStart = i;
        }
    };
    appendRuns(
        ([l]) => l,
        ([l]) => leftItemEls[l].textContent,
        '1',
        'left'
    );
    appendRuns(
        ([, r]) => r,
        ([, r]) => shuffledRightItems[r].text,
        '3',
        'right'
    );

    for (const [rowIdx, [l, r]] of rows.entries()) {
        const unlinkBtn = document.createElement('button');
        unlinkBtn.type = 'button';
        unlinkBtn.className = 'matching-unlink-btn';
        unlinkBtn.setAttribute(
            'aria-label',
            `Verknüpfung trennen: ${leftItemEls[l].textContent} – ${shuffledRightItems[r].text}`
        );
        const knot = document.createElement('span');
        knot.className = 'matching-knot';
        knot.append(globalThis.symbols.icon('cross', 13, 3.4));
        unlinkBtn.append(knot);
        unlinkBtn.style.gridColumn = '2';
        unlinkBtn.style.gridRow = String(rowIdx + 1);
        unlinkBtn.addEventListener('click', () => unlinkPair(l, r));
        group.append(unlinkBtn);
    }
    return group;
}

function renderMatchingPairs() {
    const card = cards[currentCardIndex];
    if (!card || !Array.isArray(card.pairs)) return;

    // Clear all containers (items are recreated fresh each render)
    matchingPairedSection.innerHTML = '';
    matchingUnpairedLeftCol.innerHTML = '';
    matchingUnpairedRightCol.innerHTML = '';

    // Populate unpaired left column
    for (const [i, lIdx] of unpairedLeftOrder.entries()) {
        const el = leftItemEls[lIdx];
        el.dataset.key = String(i + 1);
        el.className = 'matching-item';
        if (lIdx === selectedLeftIndex) el.classList.add('selected');
        el.setAttribute('aria-pressed', String(lIdx === selectedLeftIndex));
        matchingUnpairedLeftCol.append(el);
    }

    // Populate unpaired right column (a column with reusable items keeps its tiles)
    for (const [i, rIdx] of unpairedRightOrder.entries()) {
        const el = rightItemEls[rIdx];
        el.dataset.key = String(i + 1);
        el.className = 'matching-item';
        if (rIdx === selectedRightIndex) el.classList.add('selected');
        el.setAttribute('aria-pressed', String(rIdx === selectedRightIndex));
        matchingUnpairedRightCol.append(el);
    }

    if (isMultiCard) {
        // Paired section: BFS the bipartite pair graph into connected components,
        // render each component as one grid with run-length spans.
        const leftNeighbors = new Map();
        const rightNeighbors = new Map();
        for (const [l, r] of matchingPairs) {
            if (!leftNeighbors.has(l)) leftNeighbors.set(l, []);
            leftNeighbors.get(l).push(r);
            if (!rightNeighbors.has(r)) rightNeighbors.set(r, []);
            rightNeighbors.get(r).push(l);
        }

        const visitedLeft = new Set();
        for (const [startL] of matchingPairs) {
            if (visitedLeft.has(startL)) continue;
            const compLefts = new Set();
            const compRights = new Set();
            const bfsQueue = [startL];
            while (bfsQueue.length > 0) {
                const cl = bfsQueue.shift();
                if (compLefts.has(cl)) continue;
                compLefts.add(cl);
                visitedLeft.add(cl);
                for (const cr of leftNeighbors.get(cl) ?? []) {
                    if (compRights.has(cr)) continue;
                    compRights.add(cr);
                    for (const cl2 of rightNeighbors.get(cr) ?? []) bfsQueue.push(cl2);
                }
            }
            const compPairs = matchingPairs.filter(([l]) => compLefts.has(l));
            matchingPairedSection.append(buildPairGroup(orderComponentPairs(compPairs)));
        }
    } else {
        // Standard matching: one 1:1 row per pair, sorted by left item
        for (const pair of matchingPairs.toSorted(([a], [b]) => a - b)) {
            matchingPairedSection.append(buildPairGroup([pair]));
        }
    }

    // The columns stay while another pair can still be made — i.e. both have a
    // tile. Once one is used up (all statements placed, or only distractors
    // left), the leftovers would just be clutter; unlinking brings them back.
    const canPairMore = unpairedLeftOrder.length > 0 && unpairedRightOrder.length > 0;
    if (matchingUnpairedSection) {
        matchingUnpairedSection.classList.toggle('hidden', !canPairMore);
    }

    if (matchingProgressEl) matchingProgressEl.textContent = matchingPrompt();
}

/**
 * The line below the tiles: what to do next, or how far it is.
 * @returns {string}
 */
function matchingPrompt() {
    if (selectedLeftIndex !== null) {
        return `Was passt zu „${leftItemEls[selectedLeftIndex].textContent}“?`;
    }
    if (selectedRightIndex !== null) {
        return `Wozu passt „${shuffledRightItems[selectedRightIndex].text}“?`;
    }
    return matchingPairs.length === 0
        ? 'Tippe zwei passende Begriffe nacheinander an oder ziehe sie aufeinander.'
        : `${matchingPairs.length} von ${matchingRequiredCount} Zuordnungen`;
}

/**
 * Number keys on a matching card: first the left tile, then its partner.
 * @param {number} digit - 1-based, as shown on the tiles
 * @returns {boolean} whether the key meant a tile
 */
function handleMatchingDigit(digit) {
    if (matchingUnpairedSection.classList.contains('hidden')) return false;
    if (selectedLeftIndex === null) {
        const left = unpairedLeftOrder[digit - 1];
        if (left === undefined) return false;
        handleMatchingLeftClick(left);
    } else {
        const right = unpairedRightOrder[digit - 1];
        if (right === undefined) return false;
        handleMatchingRightClick(right);
    }
    return true;
}

function createPair(leftIndex, shuffledRightIndex) {
    if (isAnswered) return;

    // On any rejected pairing, still release the selection so the UI never
    // appears stuck with a stale (possibly invisible) selection.
    const rejectPairing = () => {
        selectedLeftIndex = null;
        selectedRightIndex = null;
        renderMatchingPairs();
    };

    // Prevent duplicate pairing
    if (matchingPairs.some(([l, r]) => l === leftIndex && r === shuffledRightIndex)) {
        rejectPairing();
        return;
    }

    // Each column decides on its own. Where every item is used at most once,
    // a paired tile leaves the column (that reveals nothing). A column with
    // reusable items keeps all its tiles, so it doesn't give away which ones
    // take more than one partner. (A 1:1 card: both columns are single-use.)
    if (!isMultiRight && matchingPairs.some(([, r]) => r === shuffledRightIndex)) {
        rejectPairing();
        return;
    }
    if (!isMultiLeft && matchingPairs.some(([l]) => l === leftIndex)) {
        rejectPairing();
        return;
    }

    matchingPairs.push([leftIndex, shuffledRightIndex]);

    if (!isMultiLeft) unpairedLeftOrder = unpairedLeftOrder.filter((i) => i !== leftIndex);
    if (!isMultiRight) {
        unpairedRightOrder = unpairedRightOrder.filter((k) => k !== shuffledRightIndex);
    }

    selectedLeftIndex = null;
    selectedRightIndex = null;
    renderMatchingPairs();
}

function handleMatchingLeftClick(leftIndex) {
    if (isAnswered || matchingDrag?.started || matchingDragJustEnded) return;
    if (selectedRightIndex === null) {
        selectedLeftIndex = selectedLeftIndex === leftIndex ? null : leftIndex;
        renderMatchingPairs();
    } else {
        createPair(leftIndex, selectedRightIndex);
    }
}

function handleMatchingRightClick(shuffledRightIndex) {
    if (isAnswered || matchingDrag?.started || matchingDragJustEnded) return;
    if (selectedLeftIndex === null) {
        selectedRightIndex = selectedRightIndex === shuffledRightIndex ? null : shuffledRightIndex;
        renderMatchingPairs();
    } else {
        createPair(selectedLeftIndex, shuffledRightIndex);
    }
}

function unlinkPair(leftIndex, rightIndex) {
    if (isAnswered || matchingDrag?.started) return;
    const prevLength = matchingPairs.length;
    matchingPairs = matchingPairs.filter(([l, r]) => !(l === leftIndex && r === rightIndex));
    if (matchingPairs.length === prevLength) return;

    // Re-add a single-use column's tile at its original position — index order
    // is the initial display order for both columns.
    if (!isMultiLeft && !unpairedLeftOrder.includes(leftIndex)) {
        unpairedLeftOrder.push(leftIndex);
        unpairedLeftOrder.sort((a, b) => a - b);
    }
    if (!isMultiRight && !unpairedRightOrder.includes(rightIndex)) {
        unpairedRightOrder.push(rightIndex);
        unpairedRightOrder.sort((a, b) => a - b);
    }
    renderMatchingPairs();
}

// ----------------------------------------------------------------------------
// Pointer-based drag & drop for matching (touch-first; tap-to-pair still works)
// ----------------------------------------------------------------------------

/** @type {object|null} Active matching drag gesture state (null when idle) */
let matchingDrag = null;

/** @type {boolean} True briefly after a drop so the synthesized click on the source tile is ignored */
let matchingDragJustEnded = false;

/** Movement in px beyond which a press counts as a drag rather than a tap */
const MATCHING_DRAG_SLOP = 8;

/** Hold duration in ms after which a touch press lifts the tile for dragging */
const MATCHING_DRAG_HOLD_MS = 220;

function blockTouchScroll(e) {
    if (e.cancelable) e.preventDefault();
}

function blockContextMenu(e) {
    e.preventDefault();
}

/**
 * Wire pointer handlers so a column tile can be dragged onto the opposite
 * column to create a pair. A plain tap falls through to the click handler.
 * Tiles keep `touch-action: pan-y`: vertical swipes scroll the page, while
 * horizontal movement (toward the other column) or a short hold starts a drag.
 * @param {HTMLElement} item
 * @param {'left'|'right'} side
 * @param {number} index - leftIndex or shuffledRightIndex depending on side
 */
function attachMatchingDragHandlers(item, side, index) {
    item.addEventListener('pointerdown', (e) => {
        if (isAnswered || matchingDrag || !e.isPrimary) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        matchingDrag = {
            side,
            index,
            item,
            pointerId: e.pointerId,
            isTouch: e.pointerType === 'touch',
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            started: false,
            moved: false,
            ghost: null,
            dropEl: null,
            dropIndex: null,
            scroller: null,
            rafId: null,
            holdTimer: null,
        };
        if (matchingDrag.isTouch) {
            matchingDrag.holdTimer = setTimeout(() => {
                if (matchingDrag && !matchingDrag.started) startMatchingDrag();
            }, MATCHING_DRAG_HOLD_MS);
        }
        try {
            item.setPointerCapture(e.pointerId);
        } catch {
            /* synthetic events (tests) have no active pointer to capture */
        }
    });
    item.addEventListener('pointermove', handleMatchingDragMove);
    item.addEventListener('pointerup', handleMatchingDragEnd);
    item.addEventListener('pointercancel', cancelMatchingDrag);
}

function startMatchingDrag() {
    const d = matchingDrag;
    clearTimeout(d.holdTimer);
    d.started = true;

    // Floating ghost that follows the pointer; the source tile stays dimmed
    const rect = d.item.getBoundingClientRect();
    const ghost = d.item.cloneNode(true);
    ghost.classList.remove('selected');
    ghost.classList.add('matching-drag-ghost');
    ghost.style.width = `${rect.width}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.setAttribute('aria-hidden', 'true');
    document.body.append(ghost);
    d.ghost = ghost;
    d.item.classList.add('dragging');
    d.scroller = findMatchingScroller();

    // While a tile is lifted the finger must move it, not scroll the page
    document.addEventListener('touchmove', blockTouchScroll, { passive: false });
    document.addEventListener('contextmenu', blockContextMenu, true);
    navigator.vibrate?.(15);

    updateMatchingDragVisuals();
    d.rafId = requestAnimationFrame(matchingAutoScrollStep);
}

function updateMatchingDragVisuals() {
    const d = matchingDrag;
    d.ghost.style.transform = `translate(${d.lastX - d.startX}px, ${d.lastY - d.startY}px) scale(1.05)`;

    // Highlight the tile under the pointer when it is a valid pairing partner
    const under = document.elementFromPoint(d.lastX, d.lastY);
    const candidate = under?.closest('.matching-item');
    let dropEl = null;
    let dropIndex = null;
    if (candidate) {
        const targetCol = d.side === 'left' ? matchingUnpairedRightCol : matchingUnpairedLeftCol;
        if (candidate.parentElement === targetCol) {
            const idx =
                d.side === 'left'
                    ? Number(candidate.dataset.rightShuffledIndex)
                    : Number(candidate.dataset.leftIndex);
            const [l, r] = d.side === 'left' ? [d.index, idx] : [idx, d.index];
            const isDuplicate = matchingPairs.some(([pl, pr]) => pl === l && pr === r);
            if (!isDuplicate) {
                dropEl = candidate;
                dropIndex = idx;
            }
        }
    }
    if (d.dropEl !== dropEl) {
        d.dropEl?.classList.remove('drop-target');
        dropEl?.classList.add('drop-target');
    }
    d.dropEl = dropEl;
    d.dropIndex = dropIndex;
}

function handleMatchingDragMove(e) {
    const d = matchingDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > MATCHING_DRAG_SLOP) d.moved = true;

    if (!d.started) {
        if (!d.isTouch) {
            if (Math.hypot(dx, dy) > 4) startMatchingDrag();
        } else if (Math.abs(dx) > MATCHING_DRAG_SLOP && Math.abs(dx) > Math.abs(dy)) {
            // Horizontal-first movement on touch: drag toward the other column
            startMatchingDrag();
        } else if (Math.abs(dy) > MATCHING_DRAG_SLOP && Math.abs(dy) > Math.abs(dx)) {
            // Vertical-first movement on touch: this gesture is a scroll
            cancelMatchingDrag(e);
            return;
        }
        if (!d.started) return;
    }
    updateMatchingDragVisuals();
}

function handleMatchingDragEnd(e) {
    const d = matchingDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const commit = d.started && d.dropIndex !== null && !isAnswered;
    const suppressClick = d.started && d.moved;
    const { side, index, dropIndex } = d;
    cleanupMatchingDrag();
    if (suppressClick) {
        // The browser may still synthesize a click on the source tile
        matchingDragJustEnded = true;
        setTimeout(() => {
            matchingDragJustEnded = false;
        }, 0);
    }
    if (commit) {
        if (side === 'left') createPair(index, dropIndex);
        else createPair(dropIndex, index);
    }
}

function cancelMatchingDrag(e) {
    const d = matchingDrag;
    if (!d || (e && e.pointerId !== d.pointerId)) return;
    cleanupMatchingDrag();
}

function cleanupMatchingDrag() {
    const d = matchingDrag;
    if (!d) return;
    clearTimeout(d.holdTimer);
    if (d.rafId !== null) cancelAnimationFrame(d.rafId);
    d.ghost?.remove();
    d.item.classList.remove('dragging');
    d.dropEl?.classList.remove('drop-target');
    try {
        d.item.releasePointerCapture(d.pointerId);
    } catch {
        /* capture may already be gone */
    }
    document.removeEventListener('touchmove', blockTouchScroll);
    document.removeEventListener('contextmenu', blockContextMenu, true);
    matchingDrag = null;
}

/**
 * Find the element that actually scrolls the matching UI, for edge auto-scroll
 * while dragging. Falls back to the page scroller.
 * @returns {Element}
 */
function findMatchingScroller() {
    let node = matchingContainer;
    while (node && node !== document.body) {
        const style = getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
            return node;
        }
        node = node.parentElement;
    }
    return document.scrollingElement ?? document.documentElement;
}

// Scroll when the lifted tile hovers near the top/bottom viewport edge, so
// off-screen tiles are reachable on small phone screens
function matchingAutoScrollStep() {
    const d = matchingDrag;
    if (!d?.started) return;
    const margin = 64;
    const viewportH = window.innerHeight;
    let dy = 0;
    if (d.lastY < margin) dy = -Math.ceil((margin - d.lastY) / 6);
    else if (d.lastY > viewportH - margin) dy = Math.ceil((d.lastY - (viewportH - margin)) / 6);
    if (dy !== 0) {
        const before = d.scroller.scrollTop;
        d.scroller.scrollTop = before + dy;
        if (d.scroller.scrollTop !== before) updateMatchingDragVisuals();
    }
    d.rafId = requestAnimationFrame(matchingAutoScrollStep);
}

/**
 * Place a profile image into the front media slot, guarding the source. Empty /
 * unsafe sources leave the slot hidden.
 * @param {string} src - media data URI or URL
 * @param {string} alt - accessible description (usually the person's name)
 */
function setIdentifyImage(src, alt) {
    identifyMediaEl.innerHTML = '';
    if (!isSafeMediaSrc(src)) {
        identifyMediaEl.classList.add('hidden');
        return;
    }
    const img = document.createElement('img');
    img.className = 'identify-photo';
    img.alt = alt || '';
    img.loading = 'lazy';
    img.src = src;
    identifyMediaEl.append(img);
    identifyMediaEl.classList.remove('hidden');
}

/**
 * Build the choice set for "pick the name" mode: the correct label plus sampled
 * distractor labels, shuffled.
 * @param {object} card
 * @param {Array<object>} pool
 * @param {object} cfg
 * @returns {Array<{card: object, isCorrect: boolean, text: string}>}
 */
function buildLabelChoices(card, pool, cfg) {
    const n = Math.max(1, cfg.distractors || 0);
    const distractors = sampleDistractors(card, pool, n);
    const choices = [
        { card, isCorrect: true, text: canonicalLabel(card, cfg) },
        ...distractors.map((c) => ({ card: c, isCorrect: false, text: canonicalLabel(c, cfg) })),
    ];
    return shuffleInPlace(choices);
}

/**
 * Build the choice set for "pick the face" mode: the correct photo plus sampled
 * distractor photos (siblings that actually have a photo), shuffled.
 * @param {object} card
 * @param {Array<object>} pool
 * @param {object} cfg
 * @returns {Array<{card: object, isCorrect: boolean, media: string}>}
 */
function buildMediaChoices(card, pool, cfg) {
    const n = Math.max(1, cfg.distractors || 0);
    const distractors = sampleDistractors(card, pool, n, (c) => isSafeMediaSrc(c.media));
    const choices = [
        { card, isCorrect: true, media: card.media },
        ...distractors.map((c) => ({ card: c, isCorrect: false, media: c.media })),
    ];
    return shuffleInPlace(choices);
}

/**
 * Render the tappable choice buttons (labels or photos) for a pick mode.
 * @param {Array<{isCorrect: boolean, text?: string, media?: string}>} choices
 * @param {'label'|'media'} kind
 */
function renderIdentifyChoices(choices, kind) {
    identifyChoicesEl.innerHTML = '';
    identifyChoicesEl.classList.remove('hidden');
    identifyChoicesEl.classList.toggle('identify-choices-media', kind === 'media');
    identifyChoicesEl.classList.toggle(
        'choices-long',
        kind === 'label' && choices.some((c) => c.text.length > 18)
    );
    for (const [i, choice] of choices.entries()) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'identify-choice';
        btn.dataset.index = String(i);
        btn.setAttribute('aria-pressed', 'false');
        if (kind === 'media') {
            const img = document.createElement('img');
            img.className = 'identify-choice-photo';
            img.alt = `Auswahl ${i + 1}`;
            img.loading = 'lazy';
            if (isSafeMediaSrc(choice.media)) img.src = choice.media;
            btn.append(img);
            btn.setAttribute('aria-label', `Bild ${i + 1} auswählen`);
        } else {
            btn.textContent = choice.text;
        }
        const key = document.createElement('kbd');
        key.className = 'key';
        key.setAttribute('aria-hidden', 'true');
        key.textContent = String(i + 1);
        btn.append(key);
        btn.addEventListener('click', () => selectIdentifyChoice(i));
        identifyChoicesEl.append(btn);
    }
}

/**
 * Single-select a pick-mode choice (radio-style highlight). The grade is applied
 * later on reveal, keeping the confidence-prompt + flip flow identical to MC.
 * @param {number} index
 */
function selectIdentifyChoice(index) {
    if (!identifyState || isAnswered) return;
    identifyState.selectedIndex = index;
    const btns = identifyChoicesEl.querySelectorAll('.identify-choice');
    for (const [i, b] of btns.entries()) {
        const sel = i === index;
        b.classList.toggle('selected', sel);
        b.setAttribute('aria-pressed', String(sel));
    }
}

/**
 * Render the front of an identify card: choose a mode (byMastery), show the
 * media and/or prompt, and build the input or choices. Stashes the per-showing
 * state in `identifyState` for the reveal step.
 * @param {object} card
 */
function renderIdentifyCard(card) {
    const cfg = card.identify || IDENTIFY_DEFAULTS;
    const pool = getIdentifyPool(card);
    const mode = pickIdentifyMode(card, cfg, pool);

    // Hide the other types' front inputs; identify owns its media + choices.
    userAnswerInput.classList.add('hidden');
    optionsContainer.classList.add('hidden');
    matchingContainer.classList.add('hidden');
    showAnswerBtn.classList.remove('hidden');

    identifyMediaEl.innerHTML = '';
    identifyMediaEl.classList.add('hidden');
    identifyChoicesEl.innerHTML = '';
    identifyChoicesEl.classList.add('hidden');

    let choices = null;
    switch (mode) {
        case 'recall': {
            // Show the face, ask for the name typed free-form. Prompt must NOT reveal
            // the name (that is the answer) — so override the question text.
            questionText.textContent = cfg.prompt || IDENTIFY_DEFAULTS.prompt;
            setIdentifyImage(card.media, cfg.prompt || '');
            userAnswerInput.classList.remove('hidden');
            userAnswerInput.value = '';
            userAnswerInput.readOnly = false;

            break;
        }
        case 'recallPart': {
            // Cued recall: show the face plus the trailing part(s) as a fill-in-the-
            // blank (e.g. "＿＿ Müller"), and ask the student to type the missing
            // first part. Easier than full recall, harder than picking from a list.
            const split = identifyRecallSplit(card, cfg);
            const cue = split ? split.cueParts.join(' ') : '';
            questionText.textContent = cue
                ? `${cfg.prompt || IDENTIFY_DEFAULTS.prompt} · ＿＿ ${cue}`
                : cfg.prompt || IDENTIFY_DEFAULTS.prompt;
            setIdentifyImage(card.media, cfg.prompt || '');
            userAnswerInput.classList.remove('hidden');
            userAnswerInput.value = '';
            userAnswerInput.readOnly = false;

            break;
        }
        case 'pickLabel': {
            questionText.textContent = cfg.prompt || IDENTIFY_DEFAULTS.prompt;
            setIdentifyImage(card.media, cfg.prompt || '');
            choices = buildLabelChoices(card, pool, cfg);
            renderIdentifyChoices(choices, 'label');

            break;
        }
        default: {
            // pickMedia: show the name, pick the matching face.
            questionText.textContent = `Welches Bild zeigt ${canonicalLabel(card, cfg)}?`;
            choices = buildMediaChoices(card, pool, cfg);
            renderIdentifyChoices(choices, 'media');
        }
    }

    identifyState = { mode, card, cfg, choices, selectedIndex: -1 };

    // Back-side reveal is filled by showAnswer.
    standardAnswerContainer.classList.add('hidden');
    identifyResultContainer.classList.add('hidden');
}

/**
 * Evaluate an identify card on reveal. The card flips to its back, so the whole
 * result — correct photo + name, and (for pick modes) whether the pick was
 * right — is rendered into the back-side reveal container. Recall mode grades
 * the typed answer against the accepted set and otherwise falls back to
 * self-grading, exactly like a free-text card.
 * @param {object} card
 */
function evaluateIdentifyCard(card) {
    const st = identifyState;
    const cfg = (st && st.cfg) || card.identify || IDENTIFY_DEFAULTS;
    const name = canonicalLabel(card, cfg);

    // Back heading = the prompt (the question being answered), not the name —
    // otherwise the name appears twice, since the reveal below already shows it.
    // updateCardContent seeded questionBack with card.question (the name).
    questionBack.textContent = questionText.textContent;

    // Reveal: the correct photo + the canonical name.
    identifyResultContainer.innerHTML = '';
    if (isSafeMediaSrc(card.media)) {
        const img = document.createElement('img');
        img.className = 'identify-reveal-photo';
        img.alt = name;
        img.src = card.media;
        identifyResultContainer.append(img);
    }
    const label = document.createElement('span');
    label.className = 'answer-label';
    label.textContent = 'Richtig ist';
    const nameEl = document.createElement('div');
    nameEl.className = 'identify-reveal-name';
    nameEl.textContent = name;
    identifyResultContainer.append(label, nameEl);
    identifyResultContainer.classList.remove('hidden');

    if (!st || st.mode === 'recall' || st.mode === 'recallPart') {
        // Free-text recall: forgiving match against the accepted answer set;
        // anything else drops to the 4-level self-grade like other text cards.
        // Cued recall (`recallPart`) grades only the missing part, so the cue the
        // student was already given doesn't count as a correct answer.
        const userAnswer = userAnswerInput.value.trim();
        if (userAnswer) {
            userAnswerDisplay.textContent = userAnswer;
            userAnswerContainer.classList.remove('hidden');
        } else {
            userAnswerContainer.classList.add('hidden');
        }
        const accepted =
            st && st.mode === 'recallPart'
                ? recallPartAccepted(card, cfg, identifyRecallSplit(card, cfg))
                : acceptedAnswers(card, cfg);
        const ok = userAnswer.length > 0 && accepted.has(normalizeAnswer(userAnswer));
        if (ok) {
            setRightVerdict();
            markAnswer(true);
            recallRating.classList.add('hidden');
            nextCardBtn.hidden = false;
        } else {
            recallRating.classList.remove('hidden');
            nextCardBtn.hidden = true;
        }
        return;
    }

    // Pick modes: auto-grade from the selection. The choice buttons live on the
    // (now-hidden) front, so correctness is communicated via the back reveal.
    const choices = st.choices || [];
    const sel = st.selectedIndex;
    for (const b of identifyChoicesEl.querySelectorAll('.identify-choice')) {
        b.disabled = true;
        b.style.pointerEvents = 'none';
    }
    const picked = sel >= 0 ? choices[sel] : null;
    const correct = !!(picked && picked.isCorrect);

    setScoreVerdict(correct ? 1 : 0);
    if (picked && !correct) {
        document.querySelector('#user-answer-label').textContent = 'Deine Wahl';
        userAnswerDisplay.textContent = canonicalLabel(picked.card, cfg);
        userAnswerContainer.classList.remove('hidden');
    }

    markAnswer(correct ? 1 : 0);
    nextCardBtn.hidden = false;
}

/**
 * A card's optional code snippet (`code` field), or '' when it has none.
 * Indentation is kept (it is Python syntax); trailing blank lines are dropped.
 * @param {object} card
 * @returns {string}
 */
function cardCode(card) {
    return card && typeof card.code === 'string' ? card.code.trimEnd() : '';
}

/**
 * The highlight.js language of a card's code: its `codeLanguage` field
 * ("python", "csharp" or an alias such as "cs") when highlight.js knows it,
 * else '' for plain text. highlight.js is looked up only now: in the minified
 * build cards.js is inlined and runs before the deferred vendor script.
 * @param {object} card
 * @returns {string}
 */
function cardCodeLanguage(card) {
    const lang =
        card && typeof card.codeLanguage === 'string' ? card.codeLanguage.trim().toLowerCase() : '';
    return lang && globalThis.hljs?.getLanguage(lang) ? lang : '';
}

/**
 * A card's code as highlighted HTML plus the language name for the label
 * ("Python", "C#"), or null when it has no code or no known language.
 * @param {object} card
 * @returns {{html: string, label: string} | null}
 */
function highlightedCode(card) {
    return globalThis.highlightCode(cardCode(card), cardCodeLanguage(card));
}

/**
 * A text of a card as HTML, its code highlighted (for the book view).
 * @param {unknown} text
 * @param {object} card
 * @returns {string}
 */
function codeHTML(text, card) {
    const box = document.createElement('span');
    box.append(globalThis.codeText(text, card.codeLanguage));
    return box.innerHTML;
}

/**
 * Show a card's code snippet in a <pre> under the question, highlighted when
 * its language is known, or hide the <pre> when the card has none.
 * @param {HTMLElement} el - The <pre class="card-code"> element
 * @param {object} card
 */
function renderCardCode(el, card) {
    if (!el) return;
    const code = cardCode(card);
    const highlighted = highlightedCode(card);
    if (highlighted) {
        el.innerHTML = highlighted.html;
        el.dataset.language = highlighted.label;
    } else {
        el.textContent = code;
        delete el.dataset.language;
    }
    el.classList.toggle('hidden', !code);
}

/**
 * Update the card content with new question data
 * @param {object} card - The card object to display
 */
function updateCardContent(card) {
    // Set question (and its code snippet, if any) on both sides
    questionText.textContent = card.question;
    questionBack.textContent = card.question;
    renderCardCode(questionCode, card);
    renderCardCode(questionBackCode, card);

    // Check if current card is identify, multiple choice, matching, or standard
    const isIdentify = cardType(card) === 'identify';
    const isMatching = !isIdentify && Array.isArray(card.pairs) && card.pairs.length > 0;
    const isMultipleChoice =
        !isMatching && !isIdentify && Array.isArray(card.options) && card.options.length > 0;

    if (isIdentify) {
        renderIdentifyCard(card);
    } else if (isMatching) {
        // Handle matching question
        userAnswerInput.classList.add('hidden');
        optionsContainer.classList.add('hidden');
        showAnswerBtn.classList.remove('hidden');

        // Reset matching state for this new card
        cleanupMatchingDrag();
        matchingPairs = [];
        selectedLeftIndex = null;
        selectedRightIndex = null;
        leftItemEls = [];
        rightItemEls = [];
        unpairedLeftOrder = [];
        unpairedRightOrder = [];
        rightRequiredCount = [];
        leftRequiredCount = [];
        matchingRequiredCount = 0;
        isMultiRight = false;
        isMultiLeft = false;
        isMultiCard = false;

        // Defensive: collapse exact duplicate pair entries so required pairing
        // counts stay reachable (a duplicate can otherwise never be fulfilled)
        const seenPairKeys = new Set();
        const cardPairs = card.pairs.filter((p) => {
            const key = `${p.left}\u0000${p.right}`;
            if (seenPairKeys.has(key)) return false;
            seenPairKeys.add(key);
            return true;
        });

        // Extract unique left values (non-null) and unique right values from pairs
        const uniqueLeftValues = [];
        const seenLeft = new Set();
        for (const p of cardPairs) {
            if (p.left !== null && p.left !== undefined && !seenLeft.has(p.left)) {
                seenLeft.add(p.left);
                uniqueLeftValues.push(p.left);
            }
        }
        const uniqueRightValues = [];
        const seenRight = new Set();
        for (const p of cardPairs) {
            if (!seenRight.has(p.right)) {
                seenRight.add(p.right);
                uniqueRightValues.push(p.right);
            }
        }

        // Required pairings per right value (0 for distractors without a left partner)
        const rightRequiredCounts = new Map();
        for (const p of cardPairs) {
            if (p.left !== null && p.left !== undefined) {
                rightRequiredCounts.set(p.right, (rightRequiredCounts.get(p.right) ?? 0) + 1);
            }
        }

        // Build shuffled right-column items from unique right values (Fisher-Yates)
        shuffledRightItems = uniqueRightValues.map((v, i) => ({ original: i, text: v }));
        for (let i = shuffledRightItems.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffledRightItems[i], shuffledRightItems[j]] = [
                shuffledRightItems[j],
                shuffledRightItems[i],
            ];
        }

        // Set required pairing counts indexed by shuffled position
        rightRequiredCount = shuffledRightItems.map(
            (item) => rightRequiredCounts.get(item.text) ?? 0
        );

        // Required pairings per left value (count occurrences in pairs with non-null right)
        const leftRequiredCounts = new Map();
        for (const p of cardPairs) {
            if (p.left !== null && p.left !== undefined) {
                leftRequiredCounts.set(p.left, (leftRequiredCounts.get(p.left) ?? 0) + 1);
            }
        }
        leftRequiredCount = uniqueLeftValues.map((v) => leftRequiredCounts.get(v) ?? 1);

        let totalRequired = 0;
        for (const c of leftRequiredCount) totalRequired += c;
        matchingRequiredCount = totalRequired;

        isMultiRight = rightRequiredCount.some((c) => c > 1);
        isMultiLeft = leftRequiredCount.some((c) => c > 1);
        isMultiCard = isMultiRight || isMultiLeft;

        // Initial ordering: left in original order, right in shuffled order
        unpairedLeftOrder = uniqueLeftValues.map((_, i) => i);
        unpairedRightOrder = shuffledRightItems.map((_, k) => k);

        // Build matching UI skeleton
        matchingContainer.innerHTML = '';
        setMatchingColumns(matchingContainer, uniqueLeftValues, uniqueRightValues);

        // For multi-card mode: say which column's tiles stay for re-use, so a
        // term that doesn't disappear after pairing isn't mistaken for a bug.
        if (isMultiCard) {
            const hint = document.createElement('div');
            hint.className = 'matching-multi-hint';
            let reusable = 'Begriffe und Zuordnungen';
            if (!isMultiRight) reusable = 'Begriffe';
            else if (!isMultiLeft) reusable = 'Zuordnungen';
            hint.textContent = `Hinweis: Einige ${reusable} können mehrfach vergeben werden.`;
            matchingContainer.append(hint);
        }

        // Paired section (top — empty initially, grows as pairs are made)
        matchingPairedSection = document.createElement('div');
        matchingPairedSection.className = 'matching-paired-section';
        matchingContainer.append(matchingPairedSection);

        // Unpaired section (column headers + two-column grid)
        matchingUnpairedSection = document.createElement('div');
        matchingUnpairedSection.className = 'matching-unpaired-section';

        const colHeaders = document.createElement('div');
        colHeaders.className = 'matching-col-headers';
        const leftHeader = document.createElement('div');
        leftHeader.className = 'matching-col-header';
        leftHeader.textContent = 'Begriff';
        const rightHeader = document.createElement('div');
        rightHeader.className = 'matching-col-header';
        rightHeader.textContent = 'Passt zu';
        colHeaders.append(leftHeader, rightHeader);
        matchingUnpairedSection.append(colHeaders);

        const unpairedCols = document.createElement('div');
        unpairedCols.className = 'matching-unpaired-cols';

        matchingUnpairedLeftCol = document.createElement('div');
        matchingUnpairedLeftCol.className = 'matching-col';
        matchingUnpairedLeftCol.id = 'matching-left-col';

        matchingUnpairedRightCol = document.createElement('div');
        matchingUnpairedRightCol.className = 'matching-col';
        matchingUnpairedRightCol.id = 'matching-right-col';

        unpairedCols.append(matchingUnpairedLeftCol, matchingUnpairedRightCol);
        matchingUnpairedSection.append(unpairedCols);
        matchingContainer.append(matchingUnpairedSection);

        // Progress line
        matchingProgressEl = document.createElement('div');
        matchingProgressEl.className = 'matching-progress';
        matchingProgressEl.id = 'matching-progress';
        matchingContainer.append(matchingProgressEl);

        // Pre-create left item elements from unique left values (placed by renderMatchingPairs)
        for (const [i, leftValue] of uniqueLeftValues.entries()) {
            const item = document.createElement('div');
            item.className = 'matching-item';
            item.dataset.leftIndex = i;
            item.setAttribute('tabindex', '0');
            item.setAttribute('role', 'button');
            item.setAttribute('aria-label', `Begriff: ${leftValue}`);
            item.textContent = leftValue;
            item.addEventListener('click', () => handleMatchingLeftClick(i));
            item.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    handleMatchingLeftClick(i);
                }
            });
            attachMatchingDragHandlers(item, 'left', i);
            leftItemEls.push(item);
        }

        // Pre-create right item elements (placed by renderMatchingPairs)
        for (const [k, rightItem] of shuffledRightItems.entries()) {
            const item = document.createElement('div');
            item.className = 'matching-item';
            item.dataset.rightShuffledIndex = k;
            item.setAttribute('tabindex', '0');
            item.setAttribute('role', 'button');
            item.setAttribute('aria-label', `Zuordnung: ${rightItem.text}`);
            item.textContent = rightItem.text;
            item.addEventListener('click', () => handleMatchingRightClick(k));
            item.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    handleMatchingRightClick(k);
                }
            });
            attachMatchingDragHandlers(item, 'right', k);
            rightItemEls.push(item);
        }

        // Place all items in initial positions
        renderMatchingPairs();

        matchingContainer.classList.remove('hidden');

        // Back-side containers
        standardAnswerContainer.classList.add('hidden');
        matchingResultContainer.classList.add('hidden');
    } else if (isMultipleChoice) {
        // Handle multiple choice question
        userAnswerInput.classList.add('hidden');
        optionsContainer.classList.remove('hidden');
        showAnswerBtn.classList.remove('hidden');

        // Clear previous options
        optionsContainer.innerHTML = '';
        const longest = longestText(card.options);
        const inPairs = card.options.length >= 4;
        optionsContainer.classList.toggle('options-short', inPairs && longest <= 10);
        optionsContainer.classList.toggle('options-medium', inPairs && longest <= 32);

        // Create a copy of options array for shuffling
        const shuffledOptions = [...card.options];
        // Create a mapping to track original indices after shuffling
        const optionMapping = shuffledOptions.map((_, index) => index);

        // Shuffle options
        for (let i = shuffledOptions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffledOptions[i], shuffledOptions[j]] = [shuffledOptions[j], shuffledOptions[i]];
            [optionMapping[i], optionMapping[j]] = [optionMapping[j], optionMapping[i]];
        }

        // Create option items with shuffled order
        for (const [index, option] of shuffledOptions.entries()) {
            const originalIndex = optionMapping[index];
            const optionItem = document.createElement('div');
            optionItem.className = 'option-item';
            optionItem.dataset.index = originalIndex;
            optionItem.setAttribute('tabindex', '0');
            optionItem.setAttribute('role', 'checkbox');
            optionItem.setAttribute('aria-checked', 'false');

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = 'option-checkbox';
            checkbox.id = `option-${index}`;
            checkbox.setAttribute('tabindex', '-1');

            const label = document.createElement('label');
            label.htmlFor = `option-${index}`;
            // The number is only a keyboard shortcut hint; as a separate badge
            // it can't be misread as part of a numeric answer ("1. 2"), and
            // touch-only devices hide it.
            const tick = document.createElement('span');
            tick.className = 'option-tick';
            tick.append(globalThis.symbols.icon('check', 14, 4));
            const keyHint = document.createElement('kbd');
            keyHint.className = 'key';
            keyHint.setAttribute('aria-hidden', 'true');
            keyHint.textContent = String(index + 1);
            const optionText = document.createElement('span');
            optionText.className = 'option-text';
            optionText.append(globalThis.codeText(option, card.codeLanguage));
            label.append(tick, optionText, keyHint);

            optionItem.append(checkbox);
            optionItem.append(label);

            // Add click handler to toggle selection
            optionItem.addEventListener('click', (e) => {
                // Clicks inside the <label> (incl. its spans) toggle the checkbox
                // natively; only clicks elsewhere on the row need a manual toggle.
                if (e.target !== checkbox && !label.contains(e.target)) {
                    toggleOption(checkbox, optionItem, selectedOptionIndices, originalIndex);
                } else {
                    // Checkbox/label toggled natively, sync state
                    syncOptionSelection(checkbox, optionItem, selectedOptionIndices, originalIndex);
                }
            });

            // Keyboard handler for option items: Space/Enter toggle, Arrow navigation
            optionItem.addEventListener('keydown', (e) => {
                switch (e.key) {
                    case ' ':
                    case 'Enter': {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleOption(checkbox, optionItem, selectedOptionIndices, originalIndex);

                        break;
                    }
                    case 'ArrowDown':
                    case 'ArrowRight': {
                        e.preventDefault();
                        e.stopPropagation();
                        const next = optionItem.nextElementSibling;
                        if (next) next.focus();

                        break;
                    }
                    case 'ArrowUp':
                    case 'ArrowLeft': {
                        e.preventDefault();
                        e.stopPropagation();
                        const prev = optionItem.previousElementSibling;
                        if (prev) prev.focus();

                        break;
                    }
                    // No default
                }
            });

            optionsContainer.append(optionItem);
        }

        // Hide the standard text-answer container (MC feedback is rendered on the
        // back as colour-coded options in showAnswer()).
        standardAnswerContainer.classList.add('hidden');
    } else {
        // Handle standard question
        userAnswerInput.classList.remove('hidden');
        optionsContainer.classList.add('hidden');
        showAnswerBtn.classList.remove('hidden');

        // Reset user answer input
        userAnswerInput.value = '';
        userAnswerInput.readOnly = false;

        // Set answer text for standard card
        answerText.textContent = card.answer;
        answerText.classList.toggle('answer-long', String(card.answer).length > 130);
        standardAnswerContainer.classList.remove('hidden');
    }

    // Reset containers
    userAnswerContainer.classList.add('hidden');
    optionsContainerBack.classList.add('hidden');
    textExplanationContainer.classList.add('hidden');
    matchingResultContainer.classList.add('hidden');
    if (!isMatching) matchingContainer.classList.add('hidden');
    // Identify media/choices are (re)built by renderIdentifyCard; only hide them
    // for the other types. The back-side reveal is always hidden on the front.
    if (!isIdentify) {
        identifyMediaEl.classList.add('hidden');
        identifyChoicesEl.classList.add('hidden');
    }
    identifyResultContainer.classList.add('hidden');

    // Explanations start folded (opt-in); verdict and calibration note are
    // filled in by showAnswer; the stamp from the last rating is cleared.
    toggleTextExplanation(false);
    mcExplanationsToggle.hidden = true;
    toggleMcExplanations(false);
    setAnswerVerdict(null);
    document.querySelector('#user-answer-label').textContent = 'Du hast geschrieben';
    calibrationCueEl.hidden = true;
    recallRating.classList.remove('decided');
    for (const b of recallRating.querySelectorAll('.recall-rating-btn')) {
        b.classList.remove('chosen');
    }

    // Reset buttons + calibration UI for the fresh card
    recallRating.classList.add('hidden');
    nextCardBtn.hidden = true;

    // Pre-answer confidence prompt: shown on the front only in self-assessment
    // mode, and skipped for already-mastered cards (adaptive — no point asking
    // about cards the student reliably knows).
    currentConfidence = null;
    confidencePrompt.classList.toggle('hidden', !calibrationMode || isCardMastered(card));
    for (const b of confidencePrompt.querySelectorAll('.confidence-btn')) {
        b.classList.remove('selected');
        b.setAttribute('aria-pressed', 'false');
    }

    // Tabindex management: prevent tabbing into back-side buttons when front is shown

    // Focus management: auto-focus the appropriate element once the card is in
    afterCardSettles(() => {
        if (isIdentify) {
            // Recall modes type into the input; pick modes act via the reveal button.
            if (
                identifyState &&
                (identifyState.mode === 'recall' || identifyState.mode === 'recallPart')
            ) {
                userAnswerInput.focus({ preventScroll: true });
            } else {
                showAnswerBtn.focus({ preventScroll: true });
            }
        } else if (isMatching) {
            showAnswerBtn.focus({ preventScroll: true });
        } else if (!isMultipleChoice && !userAnswerInput.classList.contains('hidden')) {
            userAnswerInput.focus({ preventScroll: true });
        } else if (isMultipleChoice) {
            showAnswerBtn.focus({ preventScroll: true });
        }
    });

    updateStatistics();
}

/**
 * Long statements get the wider column. Pairs and loose tiles share the
 * columns, so a pair sits exactly where its tiles came from.
 * @param {HTMLElement} container
 * @param {unknown[]} lefts
 * @param {unknown[]} rights
 */
function setMatchingColumns(container, lefts, rights) {
    const left = longestText(lefts);
    const right = longestText(rights);
    container.classList.toggle('long-right', right > 24 && right > left * 1.5);
    container.classList.toggle('long-left', left > 24 && left > right * 1.5);
}

/**
 * @param {unknown[]} texts
 * @returns {number} length of the longest one; of code its longest line
 */
function longestText(texts) {
    const lines = texts.flatMap((t) => globalThis.textWithoutMarks(t).split('\n'));
    return Math.max(0, ...lines.map((line) => line.length));
}

/**
 * The status beside an option already says right or wrong, so a leading
 * "Falsch:" or "Richtig:" of the deck's text is left out.
 * @param {unknown} text
 * @returns {string}
 */
function plainExplanation(text) {
    const plain = String(text).replace(/^(?:richtig|falsch)\s*[:–-]\s*/i, '');
    // Code keeps its case: "print() zeigt …".
    if (/^[_a-z]\w*[(.=[]/.test(plain)) return plain;
    return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/**
 * A mark that says for screen readers what the words beside it leave out.
 * @param {HTMLElement} mark
 * @param {string} name
 * @returns {HTMLElement}
 */
function namedMark(mark, name) {
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', name);
    return mark;
}

/**
 * The options again: what is right is green, what the student chose says
 * "deine Wahl". The words name facts and leave the judging out; a choice that
 * is not right gets the magnifier in a quiet colour.
 * @param {object} card
 * @param {Array<{index: number, text: string}>} shown - options in the order of the front
 */
function renderChoiceResult(card, shown) {
    const { icon, levelMark } = globalThis.symbols;
    const several = card.correct.length > 1;
    const anyRight = card.correct.some((index) => selectedOptionIndices.includes(index));
    optionsContainerBack.replaceChildren();

    for (const { index, text } of shown) {
        const isRight = card.correct.includes(index);
        const isPicked = selectedOptionIndices.includes(index);
        const row = document.createElement('div');
        row.dataset.index = String(index);
        let mark = document.createElement('span');
        let status = '';
        let kind = 'mc-neutral';
        if (isPicked && isRight) {
            kind = 'mc-correct-selected';
            status = 'deine Wahl';
            mark = namedMark(levelMark(3, 24, 'check'), 'Richtig');
        } else if (isPicked) {
            kind = 'mc-incorrect-selected';
            status = 'deine Wahl';
            mark = namedMark(levelMark(0, 24, 'lens'), 'Nicht richtig');
        } else if (isRight && several) {
            kind = 'mc-missed';
            status = anyRight ? 'auch richtig' : 'richtig';
            mark.className = 'missed-mark';
            mark.append(icon('check', 14, 3.6));
        } else if (isRight) {
            kind = 'mc-solution';
            status = 'richtig';
            mark = levelMark(3, 24, 'check');
        }
        row.className = `option-item ${kind}`;

        const textEl = document.createElement('span');
        textEl.className = 'option-text';
        textEl.append(globalThis.codeText(text, card.codeLanguage));
        const statusEl = document.createElement('span');
        statusEl.className = 'option-status';
        statusEl.textContent = status;
        row.append(mark, textEl, statusEl);

        const explanation = card.explanations?.[String(index)];
        if (explanation) {
            const box = document.createElement('div');
            box.className = 'option-explanation';
            box.append(globalThis.codeText(plainExplanation(explanation), card.codeLanguage));
            row.classList.add('explained');
            row.append(explainButton(row, globalThis.textWithoutMarks(text)), box);
        }
        optionsContainerBack.append(row);
    }

    if (card.explanation) {
        const box = document.createElement('div');
        box.className = 'option-explanation mc-card-explanation explained';
        box.textContent = plainExplanation(card.explanation);
        optionsContainerBack.append(box);
    }

    mcExplanationsToggle.hidden = !optionsContainerBack.querySelector('.option-explanation');
    toggleMcExplanations(false);
    optionsContainerBack.classList.remove('hidden');
}

/**
 * Open/close the text-card explanation (a native <details>, folded by default:
 * the long form is there for students who want it, not in everyone's way).
 * @param {boolean} [open] - force a state; toggles when omitted
 */
function toggleTextExplanation(open) {
    textExplanationContainer.open =
        typeof open === 'boolean' ? open : !textExplanationContainer.open;
}

/**
 * Fold or unfold all explanations on the back of a multiple-choice card. A
 * tap on one option opens only that one (see explainButton).
 * @param {boolean} [open] target state; without it all open, or all close
 *   once every one is open
 */
function toggleMcExplanations(open) {
    const folds = [...optionsContainerBack.querySelectorAll('.explained')];
    const next = open ?? folds.some((fold) => !fold.classList.contains('open'));
    for (const fold of folds) setExplanationOpen(fold, next);
    labelExplanationsToggle();
}

/**
 * @param {Element} fold - an option with an explanation, or the card's own one
 * @param {boolean} open
 */
function setExplanationOpen(fold, open) {
    fold.classList.toggle('open', open);
    fold.querySelector('.explain-btn')?.setAttribute('aria-expanded', String(open));
}

/** The button for all of them says what it does next. */
function labelExplanationsToggle() {
    const folds = [...optionsContainerBack.querySelectorAll('.explained')];
    const allOpen = folds.length > 0 && folds.every((fold) => fold.classList.contains('open'));
    const what = folds.length === 1 ? 'Erklärung' : 'Alle Erklärungen';
    const label = `${what} ${allOpen ? 'ausblenden' : 'einblenden'}`;
    mcExplanationsToggle.setAttribute('aria-expanded', String(allOpen));
    mcExplanationsToggle.querySelector('.explanation-label').textContent = label;
    mcExplanationsToggle
        .querySelector('.explanations-toggle-icon')
        .replaceChildren(globalThis.symbols.icon(allOpen ? 'fold' : 'unfold', 18));
}

/**
 * The arrow at the end of an option that opens its explanation.
 * @param {HTMLElement} row
 * @param {string} option - text of the option, for screen readers
 * @returns {HTMLButtonElement}
 */
function explainButton(row, option) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'explain-btn';
    btn.setAttribute('aria-label', `Erklärung zu ${option}`);
    btn.setAttribute('aria-expanded', 'false');
    btn.append(globalThis.symbols.icon('down', 18));
    btn.addEventListener('click', () => {
        setExplanationOpen(row, !row.classList.contains('open'));
        labelExplanationsToggle();
    });
    return btn;
}

/**
 * The outcome in words, with its sign. Wrong is "Noch nicht richtig" with a
 * magnifier in a quiet sand: look here again, the card simply comes back.
 * @param {0|1|3|null} level - null clears it
 * @param {string} [text]
 * @param {string} [detail] - e.g. "2 von 3 richtig ausgewählt"
 * @param {HTMLElement} [mark] - instead of the mark of the level
 */
function setAnswerVerdict(level, text = '', detail = '', mark = null) {
    answerVerdictEl.replaceChildren();
    answerVerdictEl.classList.toggle('hidden', level === null);
    if (level === null) return;
    const word = document.createElement('strong');
    word.textContent = text;
    const sign = ['lens', 'wave', 'check', 'check'][level];
    answerVerdictEl.append(mark ?? globalThis.symbols.levelMark(level, 30, sign), word);
    if (detail) {
        const more = document.createElement('span');
        more.className = 'answer-verdict-detail';
        more.textContent = detail;
        answerVerdictEl.append(more);
    }
}

/**
 * Right. If the last answer to this card was not, the magnifier comes back
 * with a tick in its lens: looked again, found it. Call it before markAnswer,
 * which adds this answer to the history.
 */
function setRightVerdict() {
    const last = spacedRepetitionData[getCardKey(cards[currentCardIndex])]?.history?.at(-1);
    if (last < SR_PASS_SCORE) {
        setAnswerVerdict(3, 'Fehler behoben!', '', globalThis.symbols.solvedMark());
    } else {
        setAnswerVerdict(3, 'Richtig');
    }
}

/**
 * @param {number} score - 0–1
 * @param {string} [detail] - only for partly right: "Richtig" says it all
 */
function setScoreVerdict(score, detail) {
    if (score >= 0.999) setRightVerdict();
    else if (score > 0) setAnswerVerdict(1, 'Teilweise richtig', detail);
    else setAnswerVerdict(0, 'Noch nicht richtig');
}

/**
 * Offer the card's own explanation below the answer (text and matching cards;
 * choice cards have it among their options).
 * @param {object} card
 */
function showExplanation(card) {
    textExplanationContent.textContent = card.explanation || '';
    textExplanationContainer.classList.toggle('hidden', !card.explanation);
}

/**
 * Flip the card to show the answer
 */
function showAnswer() {
    // Idempotent: a double tap (or Enter + click) must not grade twice.
    if (flipCard.classList.contains('flipped')) return;
    flipCard.classList.add('flipped');
    // The next key is a rating, not one more letter (and phones drop the keyboard).
    userAnswerInput.blur();
    // Enable "Zurück" so the user can flip back to the question even before grading.
    undoBtn.disabled = false;

    const card = cards[currentCardIndex];
    const isIdentify = cardType(card) === 'identify';
    const isMatching = !isIdentify && Array.isArray(card.pairs) && card.pairs.length > 0;
    const isMultipleChoice =
        !isMatching && !isIdentify && Array.isArray(card.options) && Array.isArray(card.correct);

    if (isIdentify) {
        evaluateIdentifyCard(card);
    } else if (isMatching) {
        // Evaluate matching pairs
        const { found, counted, score } = renderMatchingResult(card);
        setScoreVerdict(score, `${found} von ${counted} Paaren richtig`);
        showExplanation(card);
        markAnswer(score);
        nextCardBtn.hidden = false;
    } else if (isMultipleChoice) {
        const shown = [...optionsContainer.querySelectorAll('.option-item')].map((item) => {
            const index = Number.parseInt(item.dataset.index);
            return { index, text: card.options[index] };
        });
        renderChoiceResult(card, shown);

        // Out of all that is right or ticked, like the score: an extra tick
        // shows too, so the count is only full when the answer is perfect.
        const found = card.correct.filter((index) => selectedOptionIndices.includes(index)).length;
        const counted = new Set([...card.correct, ...selectedOptionIndices]).size;
        const score = scoreMultipleChoice(card.correct, selectedOptionIndices);
        setScoreVerdict(score, `${found} von ${counted} richtig ausgewählt`);
        markAnswer(score);
        nextCardBtn.hidden = false;
    } else {
        // Handle standard text answer display
        const userAnswer = userAnswerInput.value.trim();
        if (userAnswer) {
            userAnswerDisplay.textContent = userAnswer;
            userAnswerContainer.classList.remove('hidden');
        } else {
            userAnswerContainer.classList.add('hidden');
        }

        // Available after every answer, not just after a wrong one
        showExplanation(card);

        // Treat a normalized match (case/whitespace/trailing-punctuation
        // insensitive) with the answer or one of the card's `accept`
        // alternatives as correct; anything else falls through to self-grading.
        const isExactMatch =
            userAnswer.length > 0 && textAnswersAccepted(card).has(normalizeAnswer(userAnswer));

        if (isExactMatch) {
            // Exact text match is a fair correctness proxy: auto-grade as perfect.
            // If the student's answer equals the shown one, show it once; an
            // accepted alternative stays visible next to it.
            if (normalizeAnswer(userAnswer) === normalizeAnswer(card.answer)) {
                userAnswerContainer.classList.add('hidden');
            }
            setRightVerdict();
            markAnswer(true);
            recallRating.classList.add('hidden');
            nextCardBtn.hidden = false;
        } else {
            // Otherwise let the student grade their own recall (4-level scale),
            // which feeds the spaced-repetition ladder a finer signal than yes/no.
            // Marking the words they already had makes that comparison quick.
            if (userAnswer) renderAnswerWithHits(card.answer, userAnswer);
            recallRating.classList.remove('hidden');
            nextCardBtn.hidden = true;
        }
    }

    fitCard(visibleCardContent());

    // The shortcuts pay off here (Enter, 1–4), so this is where they're pointed
    // at — after the turn, and not on a card that's being celebrated.
    if (keyboardHintDue && answeredCards[currentCardIndex] !== 1) {
        afterCardMoves(pulseKeyboardHint);
    }

    // Focus the first actionable control after flip animation
    setTimeout(() => {
        if (!nextCardBtn.hidden) {
            nextCardBtn.focus({ preventScroll: true });
        } else if (!recallRating.classList.contains('hidden')) {
            recallRating.querySelector('.recall-rating-btn')?.focus({ preventScroll: true });
        }
    }, 400);
}

/**
 * Every term with its right partner, on the same columns as the tiles before.
 * Filled green: the student's own pair. Sand with a magnifier: another partner
 * was chosen, named below. Green frame: one more right pair.
 * @param {object} card
 * @returns {{found: number, counted: number, score: number}} right pairs, out of
 *   how many (extra pairs count too), and the share (0–1)
 */
function renderMatchingResult(card) {
    matchingResultContainer.replaceChildren();
    for (const name of ['long-right', 'long-left']) {
        matchingResultContainer.classList.toggle(name, matchingContainer.classList.contains(name));
    }
    let found = 0;

    for (const [i, el] of leftItemEls.entries()) {
        const left = el.textContent;
        const wanted = [
            ...new Set(card.pairs.filter((p) => p.left === left).map((p) => p.right)),
        ].map(String);
        const chosen = matchingPairs
            .filter(([l]) => l === i)
            .map(([, r]) => String(shuffledRightItems[r].text));
        const wrong = chosen.filter((right) => !wanted.includes(right));

        for (const right of wanted) {
            if (chosen.includes(right)) {
                found++;
                addMatchingResult('correct', left, right);
            } else if (wrong.length > 0) {
                const instead = wrong.shift();
                addMatchingResult(
                    'incorrect',
                    left,
                    right,
                    instead.length <= 24 ? `deine Wahl: ${instead}` : 'deine Wahl war anders'
                );
            } else {
                addMatchingResult('missed', left, right, 'auch richtig');
            }
        }
        for (const right of wrong)
            addMatchingResult('incorrect', left, right, 'deine Wahl, kein Paar');
    }

    matchingResultContainer.classList.remove('hidden');
    const counted = Math.max(matchingRequiredCount, matchingPairs.length);
    const score = matchingRequiredCount > 0 ? found / counted : 0;
    return { found, counted, score };
}

/**
 * @param {'correct'|'incorrect'|'missed'} kind
 * @param {string} left
 * @param {string} right
 * @param {string} [note] - small line below the partner
 */
function addMatchingResult(kind, left, right, note = '') {
    const { icon, levelMark } = globalThis.symbols;
    const row = document.createElement('div');
    row.className = `matching-result-pair ${kind}`;

    const leftTile = document.createElement('div');
    leftTile.className = 'match-tile match-left';
    leftTile.textContent = left;

    const joint = document.createElement('div');
    joint.className = 'match-joint';
    if (kind === 'missed') {
        const mark = document.createElement('span');
        mark.className = 'missed-mark';
        mark.append(icon('check', 14, 3.6));
        joint.append(mark);
    } else {
        joint.append(
            kind === 'correct'
                ? namedMark(levelMark(3, 28, 'check'), 'Richtig')
                : namedMark(levelMark(0, 28, 'lens'), 'Nicht richtig')
        );
    }

    const rightTile = document.createElement('div');
    rightTile.className = 'match-tile match-right';
    rightTile.textContent = right;
    if (note) {
        const small = document.createElement('small');
        small.textContent = note;
        rightTile.append(small);
    }
    row.append(leftTile, joint, rightTile);
    matchingResultContainer.append(row);
}

/**
 * Format a score for display: show as integer if whole, otherwise one decimal
 * @param {number} value - Score value
 * @returns {string} Formatted score
 */
function formatScore(value) {
    return Number.isInteger(value)
        ? String(value)
        : value.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

/**
 * Normalize a free-text answer for forgiving comparison: lower-case, collapse
 * internal whitespace, and drop trailing sentence punctuation. This lets
 * "Berlin." / "berlin" / "der  Bundestag " match the stored answer instead of
 * needlessly dropping the student into manual self-grading on a near-exact hit.
 * @param {string} text
 * @returns {string}
 */
function normalizeAnswer(text) {
    const collapsed = String(text ?? '')
        .trim()
        .toLowerCase()
        .replaceAll(/\s+/g, ' ');
    // Strip trailing punctuation with a plain scan: `/[.,;:!?]+$/` backtracks
    // quadratically on input like "....x".
    let end = collapsed.length;
    while (end > 0 && '.,;:!?'.includes(collapsed[end - 1])) end--;
    return collapsed.slice(0, end).trim();
}

/**
 * Accepted (normalized) answers for a free-text card: its `answer` plus any
 * per-card `accept` alternatives, e.g. the same code line with the two
 * conditions swapped.
 * @param {object} card
 * @returns {Set<string>} normalized accepted answers
 */
function textAnswersAccepted(card) {
    const accepted = new Set();
    if (typeof card.answer === 'string' && card.answer.trim()) {
        accepted.add(normalizeAnswer(card.answer));
    }
    if (Array.isArray(card.accept)) {
        for (const a of card.accept) {
            if (typeof a === 'string' && a.trim()) accepted.add(normalizeAnswer(a));
        }
    }
    return accepted;
}

// Filler words that would light up in almost any answer.
const ANSWER_STOPWORDS = new Set(
    (
        'der die das den dem des ein eine einer eines einem einen und oder mit von zu ' +
        'zum zur im in am an auf aus bei für über unter vom durch als auch ist sind ' +
        'wird werden wie so nur nicht je pro es sie er man sich the a an of to is and or'
    ).split(' ')
);

// A word of an answer: letters/digits, keeping decimals like "2.0" whole.
const ANSWER_WORD = /[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu;

/**
 * Whether a folded word can count as a match (no filler words or lone letters).
 * @param {string} w
 * @returns {boolean}
 */
function isCountedWord(w) {
    return !ANSWER_STOPWORDS.has(w) && (w.length > 1 || /\p{N}/u.test(w));
}

/**
 * Comparable form of one word: lower case, umlauts and accents folded
 * ("Schlüssel" = "Schluessel"), so spelling variants still count.
 * @param {string} word
 * @returns {string}
 */
function foldWord(word) {
    return word
        .toLowerCase()
        .replaceAll('ß', 'ss')
        .replaceAll('ä', 'ae')
        .replaceAll('ö', 'oe')
        .replaceAll('ü', 'ue')
        .normalize('NFD')
        .replaceAll(/\p{M}/gu, '');
}

/**
 * Two folded words share a stem when their common prefix covers at least
 * three quarters of the shorter one (and four letters).
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function sharesStem(a, b) {
    const shorter = Math.min(a.length, b.length);
    if (shorter < 4) return false;
    let i = 0;
    while (i < shorter && a[i] === b[i]) i++;
    return i >= Math.max(4, Math.ceil(shorter * 0.75));
}

/**
 * Split a correct answer into segments and mark the words that also occur in
 * the student's answer, so a near-miss can be compared at a glance. Longer
 * words also match by a shared stem ("Config" ↔ "Configuration", "übertragen"
 * ↔ "Übertragung", but not "Netzwerk" ↔ "Netzteil"). Filler words and single
 * letters never count.
 * @param {string} answer - the card's correct answer
 * @param {string} userAnswer - what the student typed
 * @returns {Array<{text: string, hit: boolean}>} segments that join back to `answer`
 */
function answerMatchSegments(answer, userAnswer) {
    const typedSet = new Set(
        [...String(userAnswer ?? '').matchAll(ANSWER_WORD)]
            .map((m) => foldWord(m[0]))
            .filter((w) => isCountedWord(w))
    );
    const isHit = (w) => isCountedWord(w) && [...typedSet].some((u) => u === w || sharesStem(u, w));
    const text = String(answer ?? '');
    const segments = [];
    let last = 0;
    for (const m of text.matchAll(ANSWER_WORD)) {
        if (!isHit(foldWord(m[0]))) continue;
        if (m.index > last) segments.push({ text: text.slice(last, m.index), hit: false });
        segments.push({ text: m[0], hit: true });
        last = m.index + m[0].length;
    }
    if (last < text.length) segments.push({ text: text.slice(last), hit: false });
    return mergeAdjacentHits(segments);
}

/**
 * "4 GB RAM" reads as one phrase: join hits separated only by spaces.
 * @param {Array<{text: string, hit: boolean}>} segments
 * @returns {Array<{text: string, hit: boolean}>}
 */
function mergeAdjacentHits(segments) {
    const merged = [];
    for (const seg of segments) {
        const prev = merged.at(-1);
        const beforePrev = merged.at(-2);
        if (seg.hit && prev && !prev.hit && /^ +$/.test(prev.text) && beforePrev?.hit) {
            merged.pop();
            beforePrev.text += prev.text + seg.text;
        } else if (seg.hit && prev?.hit) {
            prev.text += seg.text;
        } else {
            merged.push({ ...seg });
        }
    }
    return merged;
}

/**
 * Show the correct answer with the words the student already had marked.
 * @param {string} answer
 * @param {string} userAnswer
 */
function renderAnswerWithHits(answer, userAnswer) {
    const segments = answerMatchSegments(answer, userAnswer);
    if (!segments.some((seg) => seg.hit)) return;
    answerText.replaceChildren(
        ...segments.map((seg) => {
            if (!seg.hit) return document.createTextNode(seg.text);
            const mark = document.createElement('mark');
            mark.className = 'answer-hit';
            mark.title = 'Steht auch in deiner Antwort';
            mark.textContent = seg.text;
            return mark;
        })
    );
}

/**
 * Score a multiple-choice answer as the Jaccard overlap between the correct and
 * the selected option sets: |correct ∩ selected| / |correct ∪ selected|.
 * This rewards getting the *set* right rather than each option independently, so
 * a wrong tick or a missed correct answer meaningfully lowers the score even on
 * questions with many distractors. Selecting nothing when nothing is correct is
 * a perfect 1; any mismatch trends toward 0.
 * @param {number[]} correctIndices - Indices that should be selected
 * @param {number[]} selectedIndices - Indices the user selected
 * @returns {number} Score in [0, 1]
 */
function scoreMultipleChoice(correctIndices, selectedIndices) {
    const correct = new Set(correctIndices);
    const selected = new Set(selectedIndices);
    if (correct.size === 0 && selected.size === 0) return 1;
    let intersection = 0;
    for (const i of selected) {
        if (correct.has(i)) intersection++;
    }
    const union = correct.size + selected.size - intersection;
    return union === 0 ? 0 : intersection / union;
}

/**
 * Mark the current answer as correct or incorrect
 * @param {number|boolean} scoreOrBool - Score from 0.0 to 1.0, or boolean
 * @param {{fromRating?: boolean}} [options] - fromRating: a self-rating click,
 *   which handles its own closure and advance (see the recallRating handler)
 */
function markAnswer(scoreOrBool, { fromRating = false } = {}) {
    if (isAnswered) {
        return;
    }

    // Normalize: boolean → number (true=1, false=0), number stays as-is
    let score = scoreOrBool;
    if (typeof scoreOrBool === 'boolean') score = scoreOrBool ? 1 : 0;
    const isFullyCorrect = score === 1;
    const card = cards[currentCardIndex];

    // Capture undo snapshot BEFORE modifying state
    captureUndoSnapshot(card, score);

    isAnswered = true;
    answeredCards[currentCardIndex] = score;
    const deckName = card.sourceDeck;

    // Update spaced repetition data
    const isFromSRBuckets = activeDecks.length === 1 && activeDecks[0] === 'SR Buckets';
    if (studyMode === 'spaced-repetition' || isFromSRBuckets) {
        updateSpacedRepetition(card, score, currentConfidence, fromRating);
    }

    // Calibration: compare the pre-answer confidence with the actual outcome.
    // Works in any study mode; the undo snapshot (captured above) remembers
    // whether an entry was pushed so it can be rolled back.
    if (calibrationMode && currentConfidence !== null) {
        sessionCalibration.push({ confidence: currentConfidence, score });
        if (undoStack.length > 0) undoStack.at(-1).calibrationPushed = true;
        // Self-rated cards compare two self-judgements; the round summary
        // covers those. Auto-graded ones get the note next to the verdict.
        if (!fromRating) showCalibrationCue(currentConfidence, score);
    }
    // The round-start note has done its job once the first card is answered.
    sessionNoteEl.hidden = true;

    // Accumulate fractional scores
    correctCount += score;
    if (deckStats[deckName]) {
        deckStats[deckName].correct += score;
    }
    if (score < 1) {
        incorrectCount += 1 - score;
        if (deckStats[deckName]) {
            deckStats[deckName].incorrect += 1 - score;
        }
    }

    recordRound();

    // Celebrate once the card has turned: the result first, then the
    // confetti from it — not both flying at the same moment.
    if (isFullyCorrect && !fromRating) {
        afterCardMoves(() => {
            const solved = answerVerdictEl.querySelector('.solved-mark');
            if (!solved) {
                triggerConfetti('pop');
                return;
            }
            solved.classList.add('draw');
            later(() => triggerConfetti('pop'), SOLVED_MS);
        });
    }

    if (!fromRating) {
        recallRating.classList.add('hidden');
        nextCardBtn.hidden = false;
    }

    // If this was a multiple choice question, highlight correct/incorrect options
    // Focus the next button after marking
    if (!nextCardBtn.hidden) {
        nextCardBtn.focus({ preventScroll: true });
    }
}

/**
 * Calibration note on the card, right under the verdict it refers to — only
 * when the self-estimate and the outcome disagree (the cases worth acting on).
 * @param {number} confidence - 1 (unsicher) … 3 (sicher)
 * @param {number} score - answer score 0..1
 */
function showCalibrationCue(confidence, score) {
    const correct = score >= SR_PASS_SCORE;
    let text = '';
    if (confidence === 3 && !correct)
        text = 'Gut, dass das jetzt auffällt. Die Karte kommt früher wieder.';
    else if (confidence === 1 && correct) text = 'Besser als gedacht!';
    calibrationCueEl.textContent = text;
    calibrationCueEl.hidden = !text;
}

// ============================================================================
// Pacing: one focal event at a time
// ============================================================================
// Attention moves act → result → closure → next task. A step starts only when
// the previous one has finished moving: the celebration waits for the card to
// turn, the next card waits for the celebration to clear.

/** How long a full-score self-rating celebrates before the next card. */
const CLOSURE_MS = 750;
/** The tick is drawn into the magnifier (cards.css: .solved-tick), then the confetti. */
const SOLVED_MS = 600;
/** A beat to see which rating was chosen before moving on. */
const STAMP_MS = 250;
/** The results screen settles before the round's celebration starts. */
const RESULTS_BEAT_MS = 1400;

/** @type {number[]} timers of the current pacing sequence */
let pendingTimers = [];
/** Bumped by cancelPending(), so an in-flight advance knows it was undone. */
let advanceToken = 0;
let advancing = false;

/** @returns {boolean} */
function prefersReducedMotion() {
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Run `fn` after `ms` (immediately-ish under reduced motion) as part of the
 * current pacing sequence, so undo/leaving can cancel it.
 * @param {() => void} fn
 * @param {number} ms
 */
function later(fn, ms) {
    const id = setTimeout(
        () => {
            pendingTimers = pendingTimers.filter((t) => t !== id);
            fn();
        },
        prefersReducedMotion() ? 0 : ms
    );
    pendingTimers.push(id);
}

/**
 * Run `fn` once the card has stopped moving (the turn to the answer side, or a
 * move up from the pile). Waits for the real CSS transition rather than a
 * timer guessing its length, which drifts on a busy phone. Skipped when the
 * sequence is cancelled or the turn is interrupted.
 * @param {() => void} fn
 */
function afterCardMoves(fn) {
    const token = advanceToken;
    // getAnimations() flushes styles, so the just-started turn is included.
    Promise.all(flipCard.getAnimations().map((a) => a.finished)).then(
        () => {
            if (token === advanceToken) fn();
        },
        () => {} // interrupted (e.g. undo turned the card back): no celebration
    );
}

/** First session with a keyboard: the ⌨ toggle still has to be pointed at. */
let keyboardHintDue = false;

/** Two pulses on the small ⌨ toggle, in the periphery (opening the panel would cover the card). */
function pulseKeyboardHint() {
    const hintsToggle = document.querySelector('.keyboard-hints-toggle');
    keyboardHintDue = false;
    persistToStorage('keyboardHintsShown', '1');
    if (!hintsToggle) return;
    hintsToggle.classList.add('pulse');
    hintsToggle.addEventListener('animationend', () => hintsToggle.classList.remove('pulse'), {
        once: true,
    });
}

/** End a running hint pulse early. */
function stopKeyboardHint() {
    document.querySelector('.keyboard-hints-toggle')?.classList.remove('pulse');
}

/** Abort the current pacing sequence (undo, restart, leaving the session). */
function cancelPending() {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers = [];
    stopKeyboardHint(); // a hint pulse belongs to the card it started on
    advanceToken++;
    advancing = false;
}

/**
 * Advance to the next card, one event after the other: the celebration fades,
 * the card flies into its portion of the round bar, the next one moves up.
 */
function showNextCard() {
    if (!isAnswered || advancing) return;
    cancelPending();
    advancing = true;
    const token = advanceToken;
    const cleared = globalThis.confetti ? globalThis.confetti.clear() : Promise.resolve();
    cleared
        .then(() => (token === advanceToken ? flyToRoundBar() : undefined))
        .then(() => {
            if (token !== advanceToken) return; // undone or left meanwhile
            advancing = false;
            currentCardIndex++;
            showCurrentCard();
        });
}

/**
 * The card shrinks into the bar, where its level's portion grows by one.
 * @returns {Promise<void>} resolves when it has landed
 */
async function flyToRoundBar() {
    const level = cardLevel(spacedRepetitionData[getCardKey(cards[currentCardIndex])]) ?? 0;
    const count = countRoundLevels();
    const land = () => {
        drawLevelBar(roundBarEl, count);
        const part = roundBarEl.querySelector(`[data-level="${level}"]`);
        part.classList.add('grew');
        setTimeout(() => part.classList.remove('grew'), 300);
    };
    if (prefersReducedMotion() || typeof flipCard.getAnimations !== 'function') {
        land();
        return;
    }

    let before = 0;
    for (let firmer = 3; firmer > level; firmer--) before += count.levels[firmer];
    const middle = (before + count.levels[level] / 2) / count.total;
    const bar = roundBarEl.getBoundingClientRect();
    const card = cardContainer.getBoundingClientRect();
    const x = bar.left + bar.width * middle - (card.left + card.width / 2);
    const y = bar.top + bar.height / 2 - (card.top + card.height / 2);
    flipCard.style.setProperty('--fly-x', `${x}px`);
    flipCard.style.setProperty('--fly-y', `${y}px`);
    flipCard.classList.add('fly-away');
    const flight = flipCard.getAnimations().map((a) => a.finished);
    await Promise.allSettled(flight);
    if (flipCard.classList.contains('fly-away')) land();
}

/**
 * Run `fn` once the entering card has landed. Focusing the answer field opens
 * the keyboard on a phone, which must not resize the page mid-animation.
 * @param {() => void} fn
 */
function afterCardSettles(fn) {
    setTimeout(() => {
        if (!flipCard.classList.contains('next-up')) {
            fn();
            return;
        }
        let done = false;
        const run = () => {
            if (done) return;
            done = true;
            fn();
        };
        flipCard.addEventListener('animationend', run, { once: true });
        setTimeout(run, 700);
    }, 0);
}

/**
 * The header and the bar of the round: which card this is, how the answered
 * ones sit, and how many still wait in the pile.
 */
function updateStatistics() {
    const total = cards.length;
    cardsPositionEl.textContent = String(Math.min(currentCardIndex + 1, total));
    cardsTotalEl.textContent = String(total);
    // The pile below the card: two edges, one, or none under the last card.
    cardContainer.dataset.rest = String(Math.max(0, Math.min(total - currentCardIndex - 1, 2)));
    drawLevelBar(roundBarEl, countRoundLevels());
}

/**
 * Levels of the cards answered in this round.
 * @returns {{levels: number[], total: number}}
 */
function countRoundLevels() {
    const answered = cards.filter((_, i) => answeredCards[i] !== null);
    const { levels } = countLevels(answered.map((c) => getCardKey(c)));
    return { levels, total: cards.length };
}

// ============================================================================
// Quiz Completion & Restart
// ============================================================================

/**
 * The end of a round: the card box, what it did for the Lernstand, what next.
 * The plain score is one tap away, not the headline.
 */
function showFeedback() {
    const totalAnswered = correctCount + incorrectCount;
    const percentageCorrect =
        totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;
    finalScoreElement.textContent = `${percentageCorrect} % (${formatScore(correctCount)} von ${formatScore(totalAnswered)})`;

    const count = countLevels(cards.map((c) => getCardKey(c)));
    renderCardBox(document.querySelector('#round-box'), count);
    document.querySelector('#round-lead').textContent = roundLead(count);

    const realDecks = activeDecks.filter((d) => savedDecks[d]);
    const knowledge = computeDeckKnowledge(realDecks);
    renderRoundLernstand(knowledge, masteryTargetPercent(realDecks));
    document.querySelector('#feedback-calibration').textContent = describeCalibration();
    renderDeckStats();
    document.querySelector('#round-details').open = false;

    feedbackElement.classList.remove('hidden');
    cardContainer.classList.add('hidden');

    achievementsBeforeResults = structuredClone(achievements);
    renderFeedbackGamification();

    const isFromSRBuckets = activeDecks.length === 1 && activeDecks[0] === 'SR Buckets';
    restartBtn.style.display = isFromSRBuckets ? 'none' : '';
    uploadNewBtn.style.display = isFromSRBuckets ? 'none' : '';
    feedbackProgressBtn.style.display = isFromSRBuckets ? 'none' : '';
    returnToSrBtn.style.display = isFromSRBuckets ? '' : 'none';

    // Focus the appropriate button
    setTimeout(() => {
        if (restartBtn.style.display !== 'none') {
            restartBtn.focus({ preventScroll: true });
        } else if (returnToSrBtn.style.display !== 'none') {
            returnToSrBtn.focus({ preventScroll: true });
        }
    }, 100);
}

/**
 * @param {{levels: number[], total: number}} count - the cards of this round
 * @returns {string}
 */
function roundLead({ levels, total }) {
    const sitting = levels[3];
    const more = sitting - sessionStartSitting;
    const gain = more > 0 && sessionStartSitting > 0 ? `, ${more} mehr als vor der Runde` : '';
    if (sitting === total) {
        return total === 1 ? 'Diese Karte sitzt.' : `Alle ${total} Karten sitzen${gain}.`;
    }
    const start =
        sitting === 0
            ? `${formatCardCount(total)} geübt.`
            : `${sitting} von ${total} Karten sitzen${gain}.`;
    return `${start} Was wackelt, kommt beim nächsten Mal zuerst.`;
}

/**
 * Four compartments with the cards in them; ten cards make one bundle.
 * @param {HTMLElement} box
 * @param {{levels: number[], total: number}} count
 */
function renderCardBox(box, { levels, total }) {
    const pieces = levels.reduce((sum, n) => sum + Math.floor(n / 10) + (n % 10), 0);
    // However many cards there are, all have landed after about half a second.
    const delay = Math.min(45, 560 / Math.max(pieces, 1));
    let landed = 0;
    const piece = (level, className) => {
        const el = document.createElement('i');
        el.className = className;
        el.dataset.level = String(level);
        el.style.animationDelay = `${Math.round(landed++ * delay)}ms`;
        return el;
    };

    box.replaceChildren();
    for (const [level, n] of levels.entries()) {
        const part = document.createElement('div');
        part.className = 'box-part';
        part.dataset.level = String(level);
        const stack = document.createElement('div');
        stack.className = 'box-cards';

        const bundles = Math.floor(n / 10);
        const singles = n % 10;
        // Side by side as soon as one pile would be too high (28 and 7 px each).
        let piles = 1;
        while (piles < 4 && Math.ceil(bundles / piles) * 28 + singles * 7 > 150) piles++;
        const row = document.createElement('div');
        row.className = 'box-bundles';
        for (let p = 0; p < piles && bundles > 0; p++) {
            const pile = document.createElement('span');
            const height = Math.floor(bundles / piles) + (p < bundles % piles ? 1 : 0);
            for (let k = 0; k < height; k++) {
                const bundle = piece(level, 'box-ten');
                const band = document.createElement('b');
                band.textContent = '10';
                bundle.append(band);
                pile.append(bundle);
            }
            row.append(pile);
        }
        for (let k = 0; k < singles; k++) stack.append(piece(level, 'box-one'));
        stack.append(row);

        const label = document.createElement('div');
        label.className = 'box-label';
        const number = document.createElement('b');
        number.textContent = String(n);
        label.append(LEVEL_WORDS[level], number);
        part.append(stack, label);
        box.append(part);
    }
    const contents = levels.map((n, i) => `${LEVEL_WORDS[i]} ${n}`).join(', ');
    box.setAttribute('aria-label', `Karteikasten mit ${total} Karten: ${contents}`);
}

/**
 * Lernstand before and after the round, with the goal on the bar.
 * @param {{percent: number, total: number}} knowledge
 * @param {number} target - percent
 */
function renderRoundLernstand({ percent, total }, target) {
    const section = document.querySelector('#feedback-knowledge');
    section.classList.toggle('hidden', total === 0);
    if (total === 0) return;
    const before = sessionStartLernstand;
    section.innerHTML = `
        <div class="goal-head">
            <h3>Lernstand</h3>
            <p>${before > 0 && before !== percent ? `<span class="goal-before">vorher ${before} %</span>` : ''}<span class="goal-now">${percent} %</span></p>
        </div>
        ${goalBarHTML(before, target)}`;
    const fill = section.querySelector('.goal-fill');
    later(() => {
        fill.style.width = `${percent}%`;
    }, 1000);
}

/**
 * @param {number} percent
 * @param {number} target
 * @returns {string} trusted markup
 */
function goalBarHTML(percent, target) {
    return `<div class="goal-bar" role="img" aria-label="Lernstand, Ziel ${target} Prozent">
        <span class="goal-fill" style="width:${percent}%"></span>
        <span class="goal-mark" style="left:${target}%"><span>Ziel ${target} %</span></span>
    </div>`;
}

/**
 * How well the self-assessment of this round matched, in one sentence.
 * @returns {string} empty when nothing was assessed
 */
function describeCalibration() {
    const rated = sessionCalibration.length;
    if (rated === 0) return '';
    const gap =
        average(sessionCalibration.map((e) => (e.confidence - 1) / 2)) -
        average(sessionCalibration.map((e) => e.score));
    let judgement = 'Deine Einschätzung passt gut.';
    if (gap > 0.15)
        judgement = '„Sicher“ war öfter eine Überraschung: Schau dir diese Karten noch einmal an.';
    else if (gap < -0.15) judgement = 'Du bist strenger zu dir als nötig.';

    const sure = sessionCalibration.filter((e) => e.confidence === 3);
    if (sure.length === 0) return judgement;
    const right = sure.filter((e) => e.score >= SR_PASS_SCORE).length;
    return `Bei „Sicher“ lagst du ${right} von ${sure.length} Mal richtig. ${judgement}`;
}

/**
 * @param {number[]} values - at least one
 * @returns {number}
 */
function average(values) {
    return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Result per deck, when the round mixed several. */
function renderDeckStats() {
    deckStatsContainer.replaceChildren();
    if (activeDecks.length < 2) return;
    const list = document.createElement('ul');
    list.className = 'deck-stats-list';
    for (const [deckName, stats] of Object.entries(deckStats)) {
        const answered = stats.correct + stats.incorrect;
        if (answered === 0) continue;
        const item = document.createElement('li');
        const share = Math.round((stats.correct / answered) * 100);
        item.textContent = `${savedDecks[deckName] ? deckLabel(deckName) : deckName}: ${share} %`;
        list.append(item);
    }
    deckStatsContainer.append(list);
}

/**
 * Restart the quiz with the same cards
 */
function restartQuiz() {
    cancelPending();
    // Don't allow restart from SR buckets mode
    const isFromSRBuckets = activeDecks.length === 1 && activeDecks[0] === 'SR Buckets';
    if (isFromSRBuckets) {
        showError('Bitte nutze „Zurück zur Kartenverwaltung“, um andere Karten auszuwählen.');
        return;
    }

    currentCardIndex = 0;
    correctCount = 0;
    incorrectCount = 0;

    // Reset deck statistics
    resetDeckStats(activeDecks);

    // Reset answered cards
    answeredCards = Array.from({ length: cards.length }).fill(null);

    // Reset session-scoped accumulators too (otherwise the completion screen's
    // calibration summary double-counts, the Lernstand-gain badge measures from
    // the first run, and the undo stack carries stale snapshots across the reset).
    undoStack = [];
    undoBtn.disabled = true;
    sessionCalibration = [];
    roundRecord = null;
    achievementsBeforeResults = null;
    rememberRoundStart();

    // Reshuffle and re-order by review urgency for the repeat run
    shuffleCards();
    orderCardsForReview();

    // Reset UI
    feedbackElement.classList.add('hidden');
    cardContainer.classList.remove('hidden');
    updateStatistics();
    showCurrentCard();
}

/**
 * Return to SR Manager after completing a quiz from SR buckets
 */
function returnToSRManager() {
    cancelPending();
    // Hide quiz content, return to the hub on the "Karten verwalten" tab
    appContent.classList.add('hidden');
    feedbackElement.classList.add('hidden');
    document.querySelector('#file-input-container').hidden = false;
    setHeader('Lernkarten');
    activeDecks = [];
    openProgressView('manage');
}

/**
 * Reset the app and return to deck selection
 */
function resetAndUpload() {
    cancelPending();
    // Don't allow upload from SR buckets mode
    const isFromSRBuckets = activeDecks.length === 1 && activeDecks[0] === 'SR Buckets';
    if (isFromSRBuckets) {
        showError('Bitte nutze „Zurück zur Kartenverwaltung“, um andere Karten auszuwählen.');
        return;
    }

    // Reset everything and show file upload
    document.querySelector('#file-input-container').hidden = false;
    appContent.classList.add('hidden');
    feedbackElement.classList.add('hidden');
    cardContainer.classList.remove('hidden');
    fileInput.value = '';

    // Reset the app title
    setHeader('Lernkarten');

    // Clear any error messages
    errorMessageElement.classList.add('hidden');
    errorMessageElement.textContent = '';

    // Display saved decks
    displaySavedDecks(deckSearchInput.value);
}

// ============================================================================
// User Feedback
// ============================================================================

/**
 * Show an error message to the user
 * @param {string} message - Error message to display
 */
function showError(message) {
    // A toast, not the inline #error-message: that element lives inside the
    // quiz view and is hidden while the deck picker (where most errors come
    // from: bad file, full storage, failed library import) is shown.
    showMessage(message, 'error');
}

// ============================================================================
// UX Enhancements
// ============================================================================

/**
 * Get unique key for a card (for spaced repetition tracking)
 * Uses ||| as separator since it won't appear in normal text
 * @param {object} card - Card object
 * @returns {string} Unique card key
 */
function getCardKey(card) {
    return `${card.sourceDeck || 'unknown'}|||${card.question}`;
}

/**
 * Pure projection of the ladder: given the current step and an answer score,
 * return the resulting step and how long to wait before the next review.
 *   - score ≈ 1   → skip ahead two steps if that is confirmed, else one step:
 *                   a single right tick may have been a guess
 *   - score ≥ 0.8 → advance one step
 *   - 0.5–0.8     → keep step, review at half the interval (partial recall)
 *   - score < 0.5 → reset to the first step
 * @param {number} step - current ladder step
 * @param {number} score - answer score 0..1
 * @param {boolean} [confirmed] - the student rated the card "Einfach", or knew
 *   it the last time too
 * @returns {{step: number, waitMinutes: number}}
 */
function projectSR(step, score, confirmed = false) {
    const maxStep = SR_STEP_MINUTES.length - 1;
    if (score >= 0.999 && confirmed) {
        const newStep = Math.min(step + 2, maxStep);
        return { step: newStep, waitMinutes: SR_STEP_MINUTES[newStep] };
    }
    if (score >= SR_PASS_SCORE) {
        const newStep = Math.min(step + 1, maxStep);
        return { step: newStep, waitMinutes: SR_STEP_MINUTES[newStep] };
    }
    if (score >= SR_FAIL_SCORE) {
        // Partially correct: keep the step, but review sooner than usual.
        // (The old SM-2 logic reset everything on any score < 1, which punished
        // matching/MC cards where partial scores are the norm.)
        return { step, waitMinutes: Math.max(SR_STEP_MINUTES[step] / 2, SR_STEP_MINUTES[0]) };
    }
    return { step: 0, waitMinutes: SR_STEP_MINUTES[0] };
}

/**
 * Update spaced repetition data after answering
 * @param {object} card - Card object
 * @param {number} score - answer score 0..1
 * @param {number|null} [confidence] - pre-answer self-rated confidence (1-3), null if not captured
 * @param {boolean} [selfRated] - the student rated the card ("Einfach"), the app did not check it
 */
function updateSpacedRepetition(card, score, confidence = null, selfRated = false) {
    const key = getCardKey(card);
    const now = new Date();
    const data = spacedRepetitionData[key] ?? {
        step: 0,
        repetitions: 0,
        nextReview: now,
        history: [],
        confHistory: [],
    };

    // Backward compat with entries created before the cram ladder / calibration
    if (!data.history) data.history = [];
    if (!data.confHistory) data.confHistory = [];
    if (data.step === undefined) data.step = migrateLegacyInterval(data.interval);

    const confirmed = selfRated || data.history.at(-1) >= SR_PASS_SCORE;
    data.history.push(score);
    // Keep confHistory index-aligned with history: back-fill null for any older
    // answers recorded before calibration existed, then append this one.
    while (data.confHistory.length < data.history.length - 1) data.confHistory.push(null);
    data.confHistory.push(confidence);
    data.repetitions = (data.repetitions ?? 0) + 1;

    const projected = projectSR(data.step, score, confirmed);
    data.step = projected.step;
    data.lastReview = now;
    data.nextReview = new Date(now.getTime() + projected.waitMinutes * 60 * 1000);

    spacedRepetitionData[key] = data;
    saveSpacedRepetitionData();
}

/**
 * Map a legacy SM-2 day interval onto the cram ladder.
 * @param {number|undefined} days
 * @returns {number} ladder step index
 */
function migrateLegacyInterval(days) {
    if (!days || days <= 1) return 4; // legacy "1 Tag"
    if (days <= 4) return 5; // legacy short intervals → "3 Tage"
    return 6; // anything longer → "7 Tage"
}

/**
 * Revive and migrate raw SR data (from localStorage or a backup import):
 * date strings become Date objects, legacy SM-2 entries get a ladder step.
 */
function reviveSRData() {
    for (const data of Object.values(spacedRepetitionData)) {
        data.nextReview = new Date(data.nextReview);
        if (data.lastReview) data.lastReview = new Date(data.lastReview);
        if (data.step === undefined) data.step = migrateLegacyInterval(data.interval);
        if (!data.confHistory) data.confHistory = [];
    }
}

/**
 * Estimate how well one card is known right now (0..1).
 * Blend of the recency-weighted last scores (how well the student answers)
 * and ladder progress (how often the card was already repeated successfully).
 * Step 4 (1 Tag) counts as fully consolidated — adequate for an exam within days.
 * @param {object} data - SR entry for the card
 * @returns {number}
 */
function cardKnowledge(data) {
    if (!data?.history?.length) return 0;
    const recent = data.history.slice(-3).reverse();
    const weights = [0.6, 0.25, 0.15];
    let sum = 0;
    let weightSum = 0;
    for (const [i, s] of recent.entries()) {
        sum += s * weights[i];
        weightSum += weights[i];
    }
    const recentScore = sum / weightSum;
    const consolidation = Math.min((data.step ?? 0) / 4, 1);
    return 0.7 * recentScore + 0.3 * consolidation;
}

/**
 * How well one card sits. The single measure behind every bar, box and count:
 * 0 Üben, 1 Wackelt, 2 Fast, 3 Sitzt.
 * @param {{history?: number[], step?: number}} [data]
 * @returns {0|1|2|3|null} null: not practised yet
 */
function cardLevel(data) {
    if (!data?.history?.length) return null;
    if (cardKnowledge(data) >= SITS_FROM) return 3;
    const last = data.history.at(-1);
    if (last === 0) return 0;
    return last < SR_PASS_SCORE ? 1 : 2;
}

/**
 * @param {string[]} cardKeys
 * @returns {{levels: number[], fresh: number, total: number}} cards per level,
 *   and how many were never practised
 */
function countLevels(cardKeys) {
    const levels = [0, 0, 0, 0];
    let fresh = 0;
    for (const key of cardKeys) {
        const level = cardLevel(spacedRepetitionData[key]);
        if (level === null) fresh++;
        else levels[level]++;
    }
    return { levels, fresh, total: cardKeys.length };
}

/**
 * Every practisable card of the given decks, as storage keys.
 * @param {string[]} deckNames
 * @returns {string[]}
 */
function cardKeysOf(deckNames) {
    return deckNames.flatMap((deckName) =>
        (savedDecks[deckName]?.cards || [])
            // Pool-only identify cards (no photo) are never quizzed.
            .filter((card) => !isPoolOnlyIdentify(card))
            .map((card) => `${deckName}|||${card.question}`)
    );
}

/**
 * Draw the levels as portions of one bar, the firm ones first.
 * @param {HTMLElement} bar - .level-bar
 * @param {{levels: number[], total: number}} count
 */
function drawLevelBar(bar, { levels, total }) {
    for (const level of [3, 2, 1, 0]) {
        let part = bar.querySelector(`[data-level="${level}"]`);
        if (!part) {
            part = document.createElement('i');
            part.dataset.level = String(level);
            bar.append(part);
        }
        part.hidden = levels[level] === 0;
        part.style.width = `${(levels[level] / Math.max(total, 1)) * 100}%`;
    }
    bar.setAttribute('role', 'img');
    bar.setAttribute(
        'aria-label',
        `Von ${total} Karten: ${levels[3]} sitzen, ${levels[2]} fast, ${levels[1]} wackeln, ${levels[0]} üben`
    );
}

/**
 * Aggregate knowledge estimate over all cards of the given decks.
 * Cards never attempted count as 0, so the percentage reflects both
 * coverage and mastery — a deck is only "green" once everything sits.
 * @param {string[]} deckNames
 * @returns {{percent: number, attempted: number, total: number}}
 */
function computeDeckKnowledge(deckNames) {
    let sum = 0;
    let total = 0;
    let attempted = 0;
    for (const deckName of deckNames) {
        const deck = savedDecks[deckName];
        if (!deck?.cards) continue;
        for (const c of deck.cards) {
            // Pool-only identify cards (no photo) are never quizzed, so counting
            // them would permanently understate the readiness denominator.
            if (isPoolOnlyIdentify(c)) continue;
            total++;
            const data = spacedRepetitionData[`${deckName}|||${c.question}`];
            if (data?.history?.length) {
                attempted++;
                sum += cardKnowledge(data);
            }
        }
    }
    return { percent: total > 0 ? Math.round((sum / total) * 100) : 0, attempted, total };
}

/**
 * The Lernstand target (%) at which the given set of decks counts as mastered.
 * 95 % when every quizzable card in scope is an identify card (knowing a class
 * means knowing everyone); 80 % otherwise — including the mixed library-wide
 * "Gesamt" view, where deckNames is null/empty.
 * @param {string[]|null} [deckNames]
 * @returns {number}
 */
function masteryTargetPercent(deckNames) {
    if (!deckNames || deckNames.length === 0) return MASTERY_TARGET;
    let sawIdentify = false;
    for (const deckName of deckNames) {
        for (const c of savedDecks[deckName]?.cards || []) {
            if (isPoolOnlyIdentify(c)) continue; // never quizzed → ignore
            if (cardType(c) === 'identify') sawIdentify = true;
            else return MASTERY_TARGET; // any non-identify card → normal bar
        }
    }
    return sawIdentify ? MASTERY_TARGET_IDENTIFY : MASTERY_TARGET;
}

/**
 * SR-data entries (values) belonging to the given decks. SR keys are
 * `deckName|||question`, so we match against the exact key set derived from the
 * decks' current cards — robust even when a deck name contains odd characters.
 * Passing null/undefined returns every entry (the library-wide / "Gesamt" view,
 * including any orphaned data from deleted decks — matching the legacy behaviour).
 * @param {string[]|null} [deckNames]
 * @returns {Array<object>}
 */
function srDataForDecks(deckNames) {
    if (!deckNames) return Object.values(spacedRepetitionData);
    const keys = new Set();
    for (const d of deckNames) {
        for (const c of savedDecks[d]?.cards || []) keys.add(`${d}|||${c.question}`);
    }
    const out = [];
    for (const [key, value] of Object.entries(spacedRepetitionData)) {
        if (keys.has(key)) out.push(value);
    }
    return out;
}

/**
 * Save spaced repetition data to localStorage
 */
function saveSpacedRepetitionData() {
    const saved = persistToStorage('spacedRepetitionData', JSON.stringify(spacedRepetitionData));
    // Said once per visit: silently losing the progress is worse than one toast.
    if (!saved && !isProgressUnsaved) {
        showError('Dein Lernstand lässt sich gerade nicht speichern: Der Speicher ist voll.');
    }
    isProgressUnsaved = !saved;
}

/** The storage refused the last write: only this page knows the progress. */
let isProgressUnsaved = false;

/**
 * Load spaced repetition data from localStorage
 */
function loadSpacedRepetitionData() {
    try {
        const data = localStorage.getItem('spacedRepetitionData');
        if (data) {
            spacedRepetitionData = sanitizeSRData(JSON.parse(data));
            reviveSRData();
        }
    } catch (error) {
        console.error('Error loading spaced repetition data:', error);
        spacedRepetitionData = {};
    }
}

/**
 * Handle deck search input
 * @param {Event} event - Input event
 */
function handleDeckSearch(event) {
    const searchTerm = event.target.value.trim();
    displaySavedDecks(searchTerm);
}

/**
 * Clear informational toasts (errors stay): a new screen takes the stage, and
 * an import message must not hang over the first question.
 */
function dismissToasts() {
    for (const el of document.querySelectorAll(
        '#toast-region .message-popup:not(.message-popup--error)'
    )) {
        el.remove();
    }
}

/**
 * Show a temporary toast. Toasts stack in a shared bottom region (styled in
 * theme.css) so a quick burst — e.g. an import message followed by a
 * calibration cue — stays readable instead of piling up on top of each other.
 * @param {string} message - Message to display
 * @param {'info'|'error'} [type]
 */
function showMessage(message, type = 'info') {
    let region = document.querySelector('#toast-region');
    if (!region) {
        region = document.createElement('div');
        region.id = 'toast-region';
        region.className = 'toast-region';
        document.body.append(region);
    }
    const messageEl = document.createElement('div');
    messageEl.className = type === 'error' ? 'message-popup message-popup--error' : 'message-popup';
    // Announce to assistive tech without stealing focus; errors assertively.
    messageEl.setAttribute('role', type === 'error' ? 'alert' : 'status');
    messageEl.textContent = message;
    region.append(messageEl);
    // Keep at most three on screen; the oldest yields.
    while (region.children.length > 3) region.firstElementChild.remove();

    setTimeout(() => {
        messageEl.classList.add('show');
    }, 10);

    setTimeout(
        () => {
            messageEl.classList.remove('show');
            setTimeout(() => {
                messageEl.remove();
            }, 300);
        },
        type === 'error' ? 5000 : 3200
    );
}

// ============================================================================
// Backup & Restore
// ============================================================================

/**
 * Export all app data as a single JSON backup file
 */
function exportBackup() {
    const backup = {
        version: 1,
        exportDate: new Date().toISOString(),
        flashcardDecks: savedDecks,
        spacedRepetitionData: spacedRepetitionData,
        // Progress journey so it survives a backup/restore
        lernstandHistory: lernstandHistory,
        sessionHistory: sessionHistory,
        achievements: achievements,
        examDate: examDate,
    };

    downloadFile(
        JSON.stringify(backup, null, 2),
        'application/json',
        `lernkarten-backup-${localDay()}.json`
    );

    const deckCount = Object.keys(savedDecks).length;
    const srCount = Object.keys(spacedRepetitionData).length;
    showMessage(`Backup exportiert: ${deckCount} Decks, ${srCount} SR-Einträge.`);
}

// ============================================================================
// Undo / Go Back One Card
// ============================================================================

/**
 * Capture a snapshot of the current state before marking an answer.
 * Called from markAnswer() before any state changes.
 * @param card
 * @param score
 */
function captureUndoSnapshot(card, score) {
    const deckName = card.sourceDeck;
    const key = getCardKey(card);

    undoStack.push({
        cardIndex: currentCardIndex,
        score: score,
        correctCount: correctCount,
        incorrectCount: incorrectCount,
        deckStatsSnapshot: deckStats[deckName] ? { ...deckStats[deckName] } : null,
        deckName: deckName,
        srDataSnapshot: spacedRepetitionData[key]
            ? structuredClone(spacedRepetitionData[key])
            : null,
        srKey: key,
    });

    undoBtn.disabled = false;
}

/**
 * Undo the last answer and go back one card
 */
function undoLastAnswer() {
    // Stop any closure/advance still in progress and clear the stage.
    cancelPending();
    globalThis.confetti?.clear(1);
    // Turned but not rated yet: there is no answer of this card to take back,
    // so only turn it again. The answer to the card before stays.
    const onCard = !cardContainer.classList.contains('hidden');
    if (onCard && !isAnswered && flipCard.classList.contains('flipped')) {
        flipCard.classList.remove('flipped');
        undoBtn.disabled = undoStack.length === 0;
        if (!userAnswerInput.classList.contains('hidden')) {
            userAnswerInput.focus({ preventScroll: true });
        }
        return;
    }
    if (undoStack.length === 0) return;

    const snapshot = undoStack.pop();

    // If on feedback screen, restore card view — and take back the milestones
    // of the completion screen: finishing again awards them afresh.
    if (!feedbackElement.classList.contains('hidden')) {
        feedbackElement.classList.add('hidden');
        cardContainer.classList.remove('hidden');
        if (achievementsBeforeResults) {
            achievements = achievementsBeforeResults;
            achievementsBeforeResults = null;
        }
    }

    // Restore global counters
    correctCount = snapshot.correctCount;
    incorrectCount = snapshot.incorrectCount;

    // Restore deck stats
    if (snapshot.deckStatsSnapshot && deckStats[snapshot.deckName]) {
        deckStats[snapshot.deckName] = snapshot.deckStatsSnapshot;
    }

    // Restore SR data
    if (snapshot.srDataSnapshot) {
        spacedRepetitionData[snapshot.srKey] = snapshot.srDataSnapshot;
        saveSpacedRepetitionData();
    } else if (spacedRepetitionData[snapshot.srKey] && !snapshot.srDataSnapshot) {
        // Card had no SR data before — remove it
        delete spacedRepetitionData[snapshot.srKey];
        saveSpacedRepetitionData();
    }

    // Roll back the session calibration entry recorded for this answer
    if (snapshot.calibrationPushed) sessionCalibration.pop();
    currentConfidence = null;

    // Restore card state
    answeredCards[snapshot.cardIndex] = null;
    currentCardIndex = snapshot.cardIndex;
    isAnswered = false;
    recordRound();

    // Update UI
    undoBtn.disabled = undoStack.length === 0;
    updateStatistics();
    showCurrentCard();
}

// ============================================================================
// Confetti Animation
// ============================================================================

/**
 * Celebrate with the shared confetti engine (confetti.js). `pop` bursts from
 * the result the student is looking at (verdict, rating button, reveal badge).
 * @param {'pop'|'celebrate'|'grand'} [intensity]
 * @param {Element|null} [origin] - where a pop starts; defaults to the result
 */
function triggerConfetti(intensity = 'pop', origin = null) {
    const engine = globalThis.confetti;
    if (!engine) return;
    stopKeyboardHint(); // the celebration gets the stage to itself
    if (intensity === 'pop') engine.pop(origin || celebrationOrigin());
    else engine[intensity]();
}

/**
 * The visible result on the answer side, or the upper card area.
 * @returns {Element|{x: number, y: number}}
 */
function celebrationOrigin() {
    const candidates = [
        answerVerdictEl,
        identifyResultContainer.querySelector('.identify-reveal-name'),
    ];
    for (const el of candidates) {
        if (el && !el.classList.contains('hidden') && el.getClientRects().length > 0) return el;
    }
    const r = cardContainer.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height * 0.3, 160) };
}

// ============================================================================
// Book View / Lesemodus
// ============================================================================

/** Cards currently displayed in book view, for export */
let bookViewCurrentCards = [];

/**
 * Whether an enriched book-view entry has any answer history attached.
 * @param {{ srData?: { history?: number[] } }} e
 * @returns {boolean}
 */
function hasAnswerHistory(e) {
    return Boolean(e.srData && e.srData.history && e.srData.history.length > 0);
}

/**
 * The topic a book-view card comes from: its title, not the JSON file name.
 * A library preview was never saved, so it has none.
 * @param {{sourceDeck?: string}} card
 * @returns {string|null}
 */
function bookSourceTitle(card) {
    return savedDecks[card.sourceDeck] ? deckDisplayTitle(card.sourceDeck) : null;
}

/**
 * Render cards in book view format
 * @param {Array<object>} cardsToShow - Cards to render
 * @param {string} title - Title for the book view
 */
function openBookView(cardsToShow, title) {
    bookViewCurrentCards = cardsToShow;
    bookViewTitle.textContent = title;
    // Picker-only chrome: the subtitle ("Importiere …") and the preview CTA,
    // which the library preview re-enables right after this call.
    bookViewImportLink.classList.add('hidden');
    bookViewCards.innerHTML = '';

    // Enrich cards with SR data and sort: wrong/partial first, then correct, then unanswered
    const enriched = cardsToShow.map((card) => {
        const key = getCardKey(card);
        const srData = spacedRepetitionData[key] || null;
        return { card, srData };
    });

    enriched.sort((a, b) => {
        const aHist = a.srData && a.srData.history && a.srData.history.length > 0;
        const bHist = b.srData && b.srData.history && b.srData.history.length > 0;
        // Unanswered cards go to bottom
        if (!aHist && !bHist) return 0;
        if (!aHist) return 1;
        if (!bHist) return -1;
        // Among answered: lower average score (weaker cards) first
        const aAvg = a.srData.history.reduce((x, y) => x + y, 0) / a.srData.history.length;
        const bAvg = b.srData.history.reduce((x, y) => x + y, 0) / b.srData.history.length;
        return aAvg - bAvg;
    });

    // "Quelle" names the topic a card comes from, and only when the cards span
    // several topics: within one topic the heading already says it.
    const showSource = new Set(cardsToShow.map((c) => bookSourceTitle(c)).filter(Boolean)).size > 1;

    // Find where unanswered section starts (no SR data OR SR data with empty history)
    const firstUnansweredIdx = enriched.findIndex((e) => !hasAnswerHistory(e));
    const answeredCount = firstUnansweredIdx === -1 ? enriched.length : firstUnansweredIdx;

    for (let i = 0; i < enriched.length; i++) {
        const { card, srData } = enriched[i];

        // Insert separator before unanswered section
        if (i === answeredCount && answeredCount > 0 && answeredCount < enriched.length) {
            const separator = document.createElement('div');
            separator.className = 'book-section-separator';
            separator.textContent = `Noch nicht beantwortet (${enriched.length - answeredCount})`;
            bookViewCards.append(separator);
        }

        const cardEl = document.createElement('div');
        cardEl.className = 'book-card';

        let html = `<div class="book-card-number">Karte ${i + 1} von ${enriched.length}`;
        if (card.categories && card.categories.length > 0) {
            html += ` · ${card.categories.map((c) => sanitizeHTML(c)).join(', ')}`;
        }
        html += '</div>';

        // Attempt history badge for answered cards
        if (srData) {
            const history = srData.history || [];
            if (history.length > 0) {
                const hasPartialScores = history.some((s) => s > 0 && s < 1);
                let badgeText;
                if (hasPartialScores) {
                    // Partial scores (MC, matching): the last few attempts as a
                    // trend, oldest first ("Letzte Versuche: 25 % → 50 % → 100 %").
                    const recent = history.slice(-5).map((s) => `${Math.round(s * 100)} %`);
                    const more = history.length > recent.length ? '… → ' : '';
                    badgeText =
                        history.length === 1
                            ? `1 Versuch: ${recent[0]} richtig`
                            : `Letzte Versuche: ${more}${recent.join(' → ')}`;
                } else {
                    // Binary scores: show "X von Y Mal richtig"
                    const correctAttempts = history.filter((s) => s === 1).length;
                    badgeText = `${correctAttempts} von ${history.length} Mal richtig beantwortet`;
                }
                html += `<div class="book-card-sr-badge">${sanitizeHTML(badgeText)}</div>`;
            }
        }

        html += `<div class="book-card-question">${sanitizeHTML(card.question)}</div>`;
        if (cardCode(card)) {
            const highlighted = highlightedCode(card);
            const label = highlighted ? ` data-language="${sanitizeHTML(highlighted.label)}"` : '';
            const body = highlighted ? highlighted.html : sanitizeHTML(cardCode(card));
            html += `<pre class="card-code"${label}>${body}</pre>`;
        }

        if (cardType(card) === 'identify') {
            // An identify card has no `answer`: its answer is the photo + name.
            // The name usually is the question already (the heading above).
            if (isSafeMediaSrc(card.media)) {
                html += `<img class="book-card-photo" src="${sanitizeHTML(card.media).replaceAll('"', '&quot;')}" alt="" loading="lazy">`;
            }
            if (canonicalLabel(card) !== card.question) {
                html += `<div class="book-card-answer">${sanitizeHTML(canonicalLabel(card))}</div>`;
            }
        } else if (card.options && Array.isArray(card.options)) {
            html += '<div class="book-card-options">';
            for (let j = 0; j < card.options.length; j++) {
                const isCorrect = card.correct && card.correct.includes(j);
                html += `<div class="book-option ${isCorrect ? 'book-option-correct' : 'book-option-wrong'}">`;
                html += `${globalThis.symbols.icon(isCorrect ? 'check' : 'cross', 18, 3).outerHTML} <span>${isCorrect ? '<span class="sr-only">Richtig: </span>' : ''}${codeHTML(card.options[j], card)}</span>`;
                html += '</div>';
                if (card.explanations && card.explanations[String(j)]) {
                    html += `<div class="book-option-explanation">${codeHTML(plainExplanation(card.explanations[String(j)]), card)}</div>`;
                }
            }
            html += '</div>';
        } else if (card.pairs && Array.isArray(card.pairs)) {
            html += '<div class="book-card-pairs">';
            for (const pair of card.pairs) {
                // A distractor belongs to nothing: say so instead of a gap.
                const left = pair.left
                    ? sanitizeHTML(pair.left)
                    : '<em class="book-pair-none">passt zu nichts</em>';
                html += `<div class="book-pair-row"><span class="book-pair-left">${left}</span><span aria-hidden="true">–</span><span class="book-pair-right">${sanitizeHTML(pair.right)}</span></div>`;
            }
            html += '</div>';
        } else {
            html += `<div class="book-card-answer">${sanitizeHTML(card.answer)}</div>`;
        }
        if (card.explanation) {
            const explanation = card.options
                ? plainExplanation(card.explanation)
                : card.explanation;
            html += `<div class="book-card-explanation">${sanitizeHTML(explanation)}</div>`;
        }

        if (showSource && bookSourceTitle(card)) {
            html += `<div class="book-card-source">Quelle: ${sanitizeHTML(bookSourceTitle(card))}</div>`;
        }

        cardEl.innerHTML = html;
        bookViewCards.append(cardEl);
    }

    // Hide everything else, show book view
    document.querySelector('#file-input-container').hidden = true;
    appContent.classList.add('hidden');
    bookView.classList.remove('hidden');
}

/**
 * Export currently displayed book view cards as CSV
 */
function exportToCsv() {
    if (bookViewCurrentCards.length === 0) return;

    const rows = [
        ['Frage', 'Antwort', 'Erklärung', 'Optionen', 'Korrekte Optionen', 'Kategorien', 'Deck'],
        ...bookViewCurrentCards.map((card) => csvRow(card)),
    ];
    const csvContent = rows.map((row) => row.map((cell) => csvCell(cell)).join(';')).join('\r\n');

    // BOM for Excel UTF-8 detection
    downloadFile('\uFEFF' + csvContent, 'text/csv;charset=utf-8', 'lernkarten-export.csv');
    showMessage(`${bookViewCurrentCards.length} Karten als CSV exportiert.`);
}

/**
 * One quoted cell. German Excel expects semicolons between the cells, and it
 * takes a text that starts like a formula ("= weist zu") for one.
 * @param {unknown} value
 * @returns {string}
 */
function csvCell(value) {
    const text = String(value);
    const isFormula = /^[+=@-]/.test(text) && Number.isNaN(Number(text));
    return `"${isFormula ? "'" : ''}${text.replaceAll('"', '""')}"`;
}

/**
 * One CSV row of a book-view card; which columns it fills depends on its type.
 * @param {object} card
 * @returns {string[]}
 */
function csvRow(card) {
    const question = [card.question || '', cardCode(card)].filter(Boolean).join('\n');
    let answer = '';
    let options = '';
    let correctOptions = '';
    let explanations = [card.explanation];
    if (cardType(card) === 'identify') {
        answer = canonicalLabel(card);
    } else if (Array.isArray(card.pairs)) {
        // Matching: the answer is the list of pairs.
        answer = pairsAsText(card.pairs, '; ');
    } else if (Array.isArray(card.options)) {
        const plain = card.options.map((option) => globalThis.textWithoutMarks(option));
        options = plain.join('; ');
        correctOptions = (card.correct || []).map((i) => plain[i]).join('; ');
        const perOption = Object.entries(card.explanations || {}).map(
            ([idx, text]) =>
                `${plain[Number.parseInt(idx)] || idx}: ${globalThis.textWithoutMarks(text)}`
        );
        explanations = [...perOption, card.explanation];
    } else {
        answer = card.answer || '';
    }
    return [
        question,
        answer,
        explanations.filter(Boolean).join('; '),
        options,
        correctOptions,
        (card.categories || []).join('; '),
        card.sourceDeck || '',
    ];
}

/**
 * Export currently displayed book view cards as Anki-importable tab-separated text file
 */
function exportToAnki() {
    if (bookViewCurrentCards.length === 0) return;

    const lines = [
        '#separator:tab',
        '#html:true',
        '#tags column:4',
        '#columns:Front\tBack\tExtra\tTags',
        ...bookViewCurrentCards.map((card) => ankiLine(card)),
    ];
    downloadFile(lines.join('\n'), 'text/plain;charset=utf-8', 'lernkarten-anki-export.txt');
    showMessage(`${bookViewCurrentCards.length} Karten als Anki-Datei exportiert.`);
}

/**
 * A text of the deck for an Anki field, its code in <code> or <pre>.
 * @param {unknown} text
 * @returns {string}
 */
function ankiCode(text) {
    const tags = { code: 'code', block: 'pre' };
    return globalThis
        .codeParts(text)
        .map(({ kind, text: part }) => {
            const field = escapeAnkiField(part);
            return tags[kind] ? `<${tags[kind]}>${field}</${tags[kind]}>` : field;
        })
        .join('');
}

/**
 * One Anki note (Front, Back, Extra, Tags) of a book-view card. Multiple
 * choice puts its options on the front and the correct ones on the back.
 * @param {object} card
 * @returns {string}
 */
function ankiLine(card) {
    let front = escapeAnkiField(card.question);
    if (cardCode(card)) front += `<pre>${escapeAnkiField(cardCode(card))}</pre>`;
    let back;
    let extras = [];
    if (cardType(card) === 'identify') {
        back = escapeAnkiField(canonicalLabel(card));
    } else if (Array.isArray(card.pairs)) {
        back = escapeAnkiField(pairsAsText(card.pairs, '\n'));
    } else if (Array.isArray(card.options)) {
        const option = (i) => `${optionLetter(i)}) ${ankiCode(card.options[i])}`;
        front += '<br><br>' + card.options.map((_, i) => option(i)).join('<br>');
        back = (card.correct || []).map((i) => option(i)).join('<br>');
        extras = Object.entries(card.explanations || {}).map(
            ([idx, text]) => `${optionLetter(idx)}: ${ankiCode(text)}`
        );
    } else {
        back = escapeAnkiField(card.answer || '');
    }
    if (card.explanation) extras.push(escapeAnkiField(card.explanation));

    // Tags: categories + source deck, space-separated
    const tags = (card.categories || []).map((c) => c.replaceAll(/\s+/g, '_'));
    if (card.sourceDeck) tags.push('deck::' + card.sourceDeck.replaceAll(/\s+/g, '_'));
    return `${front}\t${back}\t${extras.join('<br>')}\t${tags.join(' ')}`;
}

/**
 * Letter of an answer option for the exports: 0 → "A", 1 → "B" …
 * @param {number|string} index
 * @returns {string}
 */
function optionLetter(index) {
    return String.fromCodePoint(65 + Number(index));
}

/**
 * Offer `content` as a file download.
 * @param {string} content
 * @param {string} type - MIME type
 * @param {string} filename
 */
function downloadFile(content, type, filename) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    // Safari reads the file only after the click: revoked at once it is empty.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Escape a string for use in an Anki tab-separated field. The file declares
 * `#html:true`, so the text is HTML-escaped first: a question such as
 * "Ist 3 < 5?" or "Was macht <title>?" must show as written, not as markup.
 * @param {unknown} text
 * @returns {string}
 */
function escapeAnkiField(text) {
    return sanitizeHTML(String(text ?? ''))
        .replaceAll('\t', ' ')
        .replaceAll('\n', '<br>');
}

/**
 * A matching card's pairs as readable text ("Deutschland → Berlin"); a
 * distractor without a left partner is marked as such.
 * @param {Array<{left?: string|null, right: string}>} pairs
 * @param {string} separator
 * @returns {string}
 */
function pairsAsText(pairs, separator) {
    return pairs
        .map((p) =>
            typeof p.left === 'string' ? `${p.left} → ${p.right}` : `(passt zu keinem) ${p.right}`
        )
        .join(separator);
}

/**
 * Open book view for cards selected via deck/category checkboxes (Lesemodus)
 */
function startBookViewFromDecks() {
    const selectedPerDeck = getSelectedFilters();
    if (selectedPerDeck.size === 0) return;

    const selectedDeckNames = [...selectedPerDeck.keys()];

    let allCards = [];
    for (const [deckName, filter] of selectedPerDeck.entries()) {
        if (savedDecks[deckName]) {
            const filtered = filterCards(savedDecks[deckName].cards, filter);
            const cardsWithSource = filtered.map((card) => ({ ...card, sourceDeck: deckName }));
            allCards = [...allCards, ...cardsWithSource];
        }
    }

    if (allCards.length === 0) return;

    openBookView(allCards, `Lesemodus — ${decksTitle(selectedDeckNames)}`);
}

/**
 * Open book view for a specific SR bucket interval
 * @param {number} level - 0–3
 */
function openBookViewForBucket(level) {
    const cardsInBucket = [];

    for (const [key, data] of Object.entries(spacedRepetitionData)) {
        if (managedLevel(data) === level) {
            const card = getCardFromKey(key);
            if (card) {
                cardsInBucket.push(card);
            }
        }
    }

    if (cardsInBucket.length === 0) {
        showMessage('Hier sind gerade keine Karten.');
        return;
    }

    const label = LEVEL_WORDS[level];
    progressView.classList.add('hidden');
    openBookView(cardsInBucket, `${label} — ${formatCardCount(cardsInBucket.length)}`);
}

// ============================================================================
// Spaced Repetition Manager
// ============================================================================

/**
 * Wire a single delegated click handler for the SR bucket list. The list is
 * rebuilt via innerHTML on every render, so per-element listeners would leak;
 * delegation on the stable container handles every (re)rendered control and
 * keeps the bucket actions off the global scope (they read `data-action`).
 */
function setupSrBucketDelegation() {
    srBucketsDisplay.addEventListener('click', (e) => {
        const actionEl = e.target.closest('[data-action]');
        if (!actionEl || !srBucketsDisplay.contains(actionEl)) return;
        const level = Number(actionEl.dataset.level);
        switch (actionEl.dataset.action) {
            case 'move': {
                handleMoveSRCard(actionEl);
                break;
            }
            case 'delete': {
                handleDeleteSRCard(actionEl);
                break;
            }
            case 'book': {
                openBookViewForBucket(level);
                break;
            }
            case 'toggle-select': {
                // The native checkbox toggle already fired; mirror it onto the bucket.
                toggleBucketSelection(level);
                break;
            }
            case 'toggle-expand': {
                toggleBucketExpansion(level);
                break;
            }
            // No default
        }
    });
}

/**
 * Render the "Karten verwalten" bucket list in the hub, one bucket per level.
 */
function displaySpacedRepetitionBuckets() {
    // Save current expanded and selected state before overwriting
    const expandedLevels = new Set(
        [...document.querySelectorAll('.sr-bucket-cards.expanded')].map((el) =>
            Number.parseInt(el.id.replace('bucket-cards-', ''))
        )
    );
    const selectedLevels = new Set(
        [...document.querySelectorAll('.sr-bucket.selected')].map((el) =>
            Number.parseInt(el.dataset.level)
        )
    );

    // Check if there are any cards with SR data
    if (Object.keys(spacedRepetitionData).length === 0) {
        srBucketsDisplay.innerHTML =
            '<div class="sr-empty-message">Hier erscheinen deine Karten, sobald du die ersten geübt hast.</div>';
        startSelectedBucketsBtn.disabled = true;
        return;
    }

    // Group cards by how well they sit, the same four levels as everywhere
    const buckets = {};
    for (const [key, data] of Object.entries(spacedRepetitionData)) {
        const levelKey = managedLevel(data);
        if (!buckets[levelKey]) {
            buckets[levelKey] = [];
        }

        // Parse the card from the key. An orphan (deck deleted, question
        // reworded) is still listed, so it can be removed, but not practised.
        const card = getCardFromKey(key);
        buckets[levelKey].push({
            key,
            card: card || {
                question: key.split('|||').slice(1).join('|||') || 'Unbekannte Frage',
            },
            orphan: !card,
        });
    }

    // What needs practice comes first
    const sortedLevels = Object.keys(buckets)
        .map(Number)
        .toSorted((a, b) => a - b);

    // Build HTML
    let html = '';
    for (const level of sortedLevels) {
        const cards = buckets[level];
        const word = LEVEL_WORDS[level];
        // Only cards that still exist can be practised ("… Karten üben").
        const playable = cards.filter((c) => !c.orphan).length;
        const orphans = cards.length - playable;
        const orphanNote = orphans > 0 ? `, ${orphans} nicht mehr im Deck` : '';

        const isExpanded = expandedLevels.has(level) ? 'expanded' : '';
        const isSelected = selectedLevels.has(level) ? 'selected' : '';
        const isChecked = selectedLevels.has(level) ? 'checked' : '';

        html += `
            <div class="sr-bucket ${isSelected}" data-level="${level}" data-count="${playable}">
                <div class="sr-bucket-header" data-action="toggle-expand" data-level="${level}">
                    <input type="checkbox" class="sr-bucket-checkbox" data-action="toggle-select" data-level="${level}" ${isChecked} aria-label="${word} zum Üben auswählen">
                    ${globalThis.symbols.levelMark(level, 24).outerHTML}
                    <button type="button" class="sr-bucket-toggle" data-action="toggle-expand" data-level="${level}" aria-expanded="${isExpanded ? 'true' : 'false'}" aria-controls="bucket-cards-${level}">
                        <span class="sr-bucket-title">${word}</span>
                        <span class="sr-bucket-sub"><span class="sr-bucket-count">${formatCardCount(playable)}${orphanNote}</span></span>
                    </button>
                    <button type="button" class="sr-bucket-book-btn" data-action="book" data-level="${level}" title="Im Lesemodus ansehen" aria-label="${word} im Lesemodus ansehen">${globalThis.symbols.icon('book').outerHTML}</button>
                </div>
                <div class="sr-bucket-cards ${isExpanded}" id="bucket-cards-${level}">
                    ${cards
                        .map(
                            ({ key, card, orphan }) => `
                        <div class="sr-card-item" data-card-key="${encodeURIComponent(key)}">
                            <div class="sr-card-question">${sanitizeHTML(card.question || 'Unbekannte Frage')}</div>
                            ${orphan ? '<div class="sr-card-orphan">Nicht mehr im Deck – „Aufräumen“ entfernt den Eintrag.</div>' : ''}
                            <div class="sr-card-meta">
                                <div class="sr-card-actions">
                                    <button type="button" class="link-btn" data-action="move" data-level="${level}" title="Anders einordnen">
                                        Verschieben
                                    </button>
                                    <button type="button" class="link-btn" data-action="delete" title="Aus der Wiederholung entfernen (der Lernfortschritt dieser Karte wird gelöscht)">
                                        Löschen
                                    </button>
                                </div>
                            </div>
                        </div>
                    `
                        )
                        .join('')}
                </div>
            </div>
        `;
    }

    srBucketsDisplay.innerHTML = html;
    updateStartBucketButton();
}

/**
 * "1 Karte" / "5 Karten".
 * @param {number} n
 * @returns {string}
 */
function formatCardCount(n) {
    return n === 1 ? '1 Karte' : `${n} Karten`;
}

/**
 * The level a practised card is listed under in "Karten verwalten".
 * @param {object} data - SR entry
 * @returns {0|1|2|3}
 */
function managedLevel(data) {
    return cardLevel(data) ?? 0;
}

/**
 * Toggle bucket expansion
 * @param {number} level - 0–3
 */
function toggleBucketExpansion(level) {
    const cardsContainer = document.querySelector(`#bucket-cards-${level}`);
    const expanded = cardsContainer.classList.toggle('expanded');
    document
        .querySelector(`.sr-bucket-toggle[data-level="${level}"]`)
        ?.setAttribute('aria-expanded', String(expanded));
}

/**
 * Toggle bucket selection
 * @param {number} level - 0–3
 */
function toggleBucketSelection(level) {
    const bucket = document.querySelector(`.sr-bucket[data-level="${level}"]`);
    bucket.classList.toggle('selected');
    updateStartBucketButton();
}

/**
 * Update the state of the start button based on selected buckets
 */
function updateStartBucketButton() {
    const selected = [...document.querySelectorAll('.sr-bucket.selected')];
    const cardCount = selected.reduce((n, el) => n + Number(el.dataset.count || 0), 0);
    startSelectedBucketsBtn.disabled = cardCount === 0;
    startSelectedBucketsBtn.textContent =
        cardCount > 0 ? `${formatCardCount(cardCount)} üben` : 'Ausgewählte Karten üben';
}

/**
 * Select all SR buckets
 */
function selectAllSRBuckets() {
    for (const bucket of document.querySelectorAll('.sr-bucket')) {
        bucket.classList.add('selected');
        const checkbox = bucket.querySelector('.sr-bucket-checkbox');
        if (checkbox) checkbox.checked = true;
    }
    updateStartBucketButton();
}

/**
 * Deselect all SR buckets
 */
function deselectAllSRBuckets() {
    for (const bucket of document.querySelectorAll('.sr-bucket')) {
        bucket.classList.remove('selected');
        const checkbox = bucket.querySelector('.sr-bucket-checkbox');
        if (checkbox) checkbox.checked = false;
    }
    updateStartBucketButton();
}

/**
 * Start practice session with selected buckets
 */
function startSelectedBuckets() {
    const selectedBuckets = [...document.querySelectorAll('.sr-bucket.selected')];
    if (selectedBuckets.length === 0) {
        showError('Bitte wähle mindestens eine Gruppe aus.');
        return;
    }

    // Collect all cards from selected buckets
    const selectedCards = [];
    for (const bucket of selectedBuckets) {
        const level = Number.parseInt(bucket.dataset.level);
        for (const [key, data] of Object.entries(spacedRepetitionData)) {
            if (managedLevel(data) === level) {
                const card = getCardFromKey(key);
                if (card) {
                    // Add sourceDeck to maintain compatibility with quiz system
                    selectedCards.push({
                        ...card,
                        sourceDeck: card.sourceDeck || 'SR Practice',
                    });
                }
            }
        }
    }

    if (selectedCards.length === 0) {
        showError('In deiner Auswahl sind gerade keine Karten.');
        return;
    }

    // The weakest level first, within a level the card that has waited longest
    selectedCards.sort((a, b) => {
        const x = spacedRepetitionData[getCardKey(a)];
        const y = spacedRepetitionData[getCardKey(b)];
        return managedLevel(x) - managedLevel(y) || new Date(x.nextReview) - new Date(y.nextReview);
    });

    // Set active decks for title display
    activeDecks = ['SR Buckets'];

    // Bucket practice always runs as spaced repetition
    studyMode = 'spaced-repetition';

    // Update the app title
    updateAppTitle(['SR Buckets']);

    // Close the hub and show quiz
    const savedDecksContainer = document.querySelector('#saved-decks-container');
    const uploadSection = document.querySelector('.upload-section');
    const subtitle = document.querySelector('#app-subtitle');

    progressView.classList.add('hidden');
    savedDecksContainer.classList.remove('hidden');
    if (uploadSection) uploadSection.classList.remove('hidden');
    if (subtitle) subtitle.classList.remove('hidden');

    // Initialize the quiz with selected cards
    initializeQuiz(selectedCards);
}

/**
 * Handler for move button click - extracts key from data attributes
 * @param button
 */
function handleMoveSRCard(button) {
    const cardItem = button.closest('.sr-card-item');
    const cardKey = decodeURIComponent(cardItem.dataset.cardKey);
    moveSRCard(cardKey, Number.parseInt(button.dataset.level));
}

/**
 * Handler for delete button click - extracts key from data attributes
 * @param button
 */
function handleDeleteSRCard(button) {
    const cardItem = button.closest('.sr-card-item');
    const cardKey = decodeURIComponent(cardItem.dataset.cardKey);
    deleteSRCard(cardKey);
}

/**
 * File a card under another level. The level follows from the answers, so this
 * counts like the last three answers rated that way (see cardKnowledge).
 * @param {string} cardKey
 * @param {number} currentLevel - 0–3
 */
async function moveSRCard(cardKey, currentLevel) {
    const legend = LEVEL_WORDS.map((word, i) => `${i + 1} = ${word}`).join(', ');
    const input = await uiPrompt(`Wie gut sitzt die Karte?\n${legend}`, String(currentLevel + 1), {
        confirmText: 'Verschieben',
    });

    if (input === null) return; // Cancelled

    const level = Number.parseInt(input.trim()) - 1;
    if (!LEVEL_WORDS[level]) {
        showError(`Bitte gib eine Zahl von 1 bis ${LEVEL_WORDS.length} ein.`);
        return;
    }

    const data = spacedRepetitionData[cardKey];
    if (!data) {
        showError('Karte wurde nicht gefunden.');
        return;
    }
    Object.assign(data, filedUnder(data, level));
    saveSpacedRepetitionData();
    displaySpacedRepetitionBuckets();
    showMessage(`Karte zu „${LEVEL_WORDS[level]}“ verschoben.`);
}

/**
 * @param {{history?: number[], confHistory?: Array<number|null>}} data - SR entry
 * @param {0|1|2|3} level
 * @returns {{history: number[], confHistory: Array<number|null>, step: number, nextReview: Date}}
 *   what to change so that cardLevel gives this level
 */
function filedUnder(data, level) {
    const score = [0, 0.6, 0.85, 1][level];
    const { step, waitMinutes } = projectSR(0, score, true);
    const history = [...(data.history ?? []), score, score, score];
    // Aligned with the history; these answers had no self-estimate.
    const confHistory = [...(data.confHistory ?? [])];
    while (confHistory.length < history.length) confHistory.push(null);
    return {
        history,
        confHistory,
        step,
        nextReview: new Date(Date.now() + waitMinutes * 60 * 1000),
    };
}

/**
 * Delete a card from the SR system
 * @param cardKey
 */
async function deleteSRCard(cardKey) {
    const ok = await uiConfirm(
        'Diese Karte aus der Wiederholung entfernen? Ihr Lernfortschritt wird gelöscht.',
        {
            confirmText: 'Entfernen',
            danger: true,
        }
    );
    if (!ok) return;

    delete spacedRepetitionData[cardKey];
    saveSpacedRepetitionData();
    displaySpacedRepetitionBuckets();
    showMessage('Karte aus der Wiederholung entfernt.');
}

/**
 * Cleanup orphaned SR data. Two kinds of orphans:
 *   1. Deck-level: deck was deleted entirely.
 *   2. Question-level: deck still exists but the question text changed
 *      (e.g. after re-importing an updated library deck), so the old
 *      "deckName|||oldQuestionText" key no longer matches any card.
 */
async function cleanupOrphanedSRData() {
    const orphanedKeys = [];
    const deckQuestionSets = new Map();

    for (const key of Object.keys(spacedRepetitionData)) {
        const sepIndex = key.indexOf('|||');
        if (sepIndex === -1) continue;
        const deckName = key.slice(0, sepIndex);
        const question = key.slice(sepIndex + 3);

        const deck = savedDecks[deckName];
        if (!deck) {
            orphanedKeys.push(key);
            continue;
        }

        let questionSet = deckQuestionSets.get(deckName);
        if (!questionSet) {
            questionSet = new Set((deck.cards || []).map((c) => c && c.question));
            deckQuestionSets.set(deckName, questionSet);
        }
        if (!questionSet.has(question)) {
            orphanedKeys.push(key);
        }
    }

    if (orphanedKeys.length === 0) {
        showMessage('Keine verwaisten Einträge gefunden. Alles sauber!');
        return;
    }

    const ok = await uiConfirm(
        `${orphanedKeys.length} verwaiste Einträge gefunden (gelöschte Decks oder geänderte Fragen). Jetzt entfernen?`,
        { confirmText: 'Entfernen', danger: true }
    );
    if (!ok) return;

    for (const key of orphanedKeys) {
        delete spacedRepetitionData[key];
    }

    saveSpacedRepetitionData();
    displaySpacedRepetitionBuckets();
    showMessage(`${orphanedKeys.length} verwaiste Einträge entfernt.`);
}

/**
 * Get card object from SR data key
 * Key format: "deckName|||question"
 * @param key
 */
function getCardFromKey(key) {
    const parts = key.split('|||');
    if (parts.length < 2) {
        console.warn('Invalid key format:', key);
        return null;
    }

    const deckName = parts[0];
    const question = parts.slice(1).join('|||'); // Handle ||| in question (unlikely but safe)

    // Try to find the card in saved decks
    if (savedDecks[deckName]) {
        const found = savedDecks[deckName].cards.find((card) => card.question === question);
        if (found) {
            return { ...found, sourceDeck: deckName };
        }
    }

    // Deck deleted, or the question was reworded in an update: there is no
    // card to show or practise (it used to come back as a card whose answer
    // read "Nicht verfügbar"). "Aufräumen" removes such entries.
    return null;
}

// ============================================================================
// Progress & Meta-Assessment (the "Lernreise")
// ============================================================================

/**
 * Read a JSON value from localStorage, falling back on parse/IO errors.
 * @param {string} key
 * @param {*} fallback
 */
function readJsonStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

/** Load the progress journals (trend snapshots, session log, achievements, exam date). */
function loadProgressData() {
    // Sanitized on load too: storage may still hold values from an older,
    // unvalidated backup import.
    lernstandHistory = sanitizeLernstandHistory(readJsonStorage('lernstandHistory', []));
    sessionHistory = sanitizeSessionHistory(readJsonStorage('sessionHistory', []));
    achievements = sanitizeAchievements(readJsonStorage('achievements', null));
    const storedExam = readStorage('examDate');
    examDate = storedExam && ISO_DAY_RE.test(storedExam) ? storedExam : null;
}

/** Persist the session log + achievements (snapshots are saved as they are recorded). */
function saveProgressData() {
    persistToStorage('sessionHistory', JSON.stringify(sessionHistory));
    persistToStorage('achievements', JSON.stringify(achievements));
}

/**
 * A card that sits is not asked "Wie sicher bist du?" any more.
 * @param {object} card
 */
function isCardMastered(card) {
    return cardLevel(spacedRepetitionData[getCardKey(card)]) === 3;
}

/**
 * Calibration across all confidence-rated answers: an overall agreement score
 * (1 − mean abs error of normalized confidence vs. outcome) plus a per-level
 * accuracy breakdown for the reliability chart.
 * @param {string[]} [deckNames] Restrict to these decks; omit for the whole library.
 * @returns {{percent:number|null, pairs:number, byLevel:Array<{level:number,count:number,accuracy:number|null}>}}
 */
function computeCalibration(deckNames) {
    const byLevel = [
        { level: 1, sum: 0, n: 0 },
        { level: 2, sum: 0, n: 0 },
        { level: 3, sum: 0, n: 0 },
    ];
    let pairs = 0;
    let errSum = 0;
    for (const data of srDataForDecks(deckNames)) {
        if (!data.confHistory || !data.history) continue;
        for (const [i, c] of data.confHistory.entries()) {
            if (c === null || c === undefined) continue;
            const score = data.history[i] ?? 0;
            const bucket = byLevel[c - 1];
            if (bucket) {
                bucket.sum += score;
                bucket.n++;
            }
            errSum += Math.abs((c - 1) / 2 - score);
            pairs++;
        }
    }
    return {
        percent: pairs > 0 ? Math.round((1 - errSum / pairs) * 100) : null,
        pairs,
        byLevel: byLevel.map((l) => ({
            level: l.level,
            count: l.n,
            accuracy: l.n > 0 ? Math.round((l.sum / l.n) * 100) : null,
        })),
    };
}

/**
 * Append a snapshot of overall Lernstand for the current round, so the
 * journey curve grows per session (and therefore within a single cram day, not
 * only across calendar days). No-op until at least one card has been studied.
 */
function recordLernstandSnapshot() {
    const allDecks = Object.keys(savedDecks);
    if (allDecks.length === 0) return null;
    const knowledge = computeDeckKnowledge(allDecks);
    if (knowledge.attempted === 0) return null;

    const cal = computeCalibration();
    const perDeck = {};
    for (const d of allDecks) {
        const k = computeDeckKnowledge([d]);
        if (k.attempted > 0) perDeck[d] = k.percent;
    }
    const entry = {
        date: localDay(),
        overallPercent: knowledge.percent,
        attempted: knowledge.attempted,
        total: knowledge.total,
        masteredCount: countLevels(cardKeysOf(allDecks)).levels[3],
        calibration: cal.percent,
        perDeck,
    };
    lernstandHistory.push(entry);
    if (lernstandHistory.length > 120) lernstandHistory = lernstandHistory.slice(-120);
    return entry;
}

/** Append a record of the current round: the cards answered so far. */
function recordSession() {
    const cardsAnswered = answeredCards.filter((a) => a !== null).length;
    if (cardsAnswered === 0) return null;
    const realDecks = activeDecks.filter((d) => savedDecks[d]);
    const totalAnswered = correctCount + incorrectCount;
    const avgConfidence =
        sessionCalibration.length > 0
            ? sessionCalibration.reduce((a, e) => a + e.confidence, 0) / sessionCalibration.length
            : null;
    const entry = {
        endedAt: new Date().toISOString(),
        deckNames: realDecks.length > 0 ? realDecks : activeDecks,
        cardsAnswered,
        correct: Math.round(correctCount * 10) / 10,
        avgScore: totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0,
        avgConfidence,
    };
    sessionHistory.push(entry);
    if (sessionHistory.length > 50) sessionHistory = sessionHistory.slice(-50);
    return entry;
}

/**
 * Bring the progress journals up to the last answer: the round has one entry in
 * the session log and one Lernstand snapshot, and both are replaced with every
 * answer. However the student leaves (back button, closed tab, empty battery),
 * the cards played so far count. Undoing the only answer removes both.
 */
function recordRound() {
    if (roundRecord) {
        const { sessionEntry, snapshotEntry } = roundRecord;
        sessionHistory = sessionHistory.filter((e) => e !== sessionEntry);
        lernstandHistory = lernstandHistory.filter((e) => e !== snapshotEntry);
    }
    const sessionEntry = recordSession();
    const snapshotEntry = sessionEntry ? recordLernstandSnapshot() : null;
    roundRecord = sessionEntry ? { sessionEntry, snapshotEntry } : null;
    persistToStorage('lernstandHistory', JSON.stringify(lernstandHistory));
    saveProgressData();
}

/**
 * Record any newly-crossed mastery milestones (deck Lernstand ≥ its target —
 * 80 %, or 95 % for identify decks).
 * @returns {string[]} human-readable labels for milestones earned just now
 */
function checkAchievements() {
    const earned = [];
    for (const d of activeDecks.filter((x) => savedDecks[x])) {
        const k = computeDeckKnowledge([d]);
        if (
            k.total > 0 &&
            k.percent >= masteryTargetPercent([d]) &&
            !achievements.deckMastered[d]
        ) {
            achievements.deckMastered[d] = new Date().toISOString();
            earned.push(`Deck gemeistert: ${deckLabel(d)}`);
        }
    }
    if (earned.length > 0) saveProgressData();
    return earned;
}

/**
 * What was special in this round: a mastered deck, a personal best. The gain in
 * Lernstand has its own place above.
 */
function renderFeedbackGamification() {
    const el = document.querySelector('#feedback-gamification');
    const parts = [];
    const earned = checkAchievements();
    for (const m of earned) parts.push(`<span class="gam-badge">${sanitizeHTML(m)}</span>`);

    const totalAnswered = correctCount + incorrectCount;
    const pct = totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;
    const previousBest = achievements.bestSessionScore;
    if (pct > previousBest) {
        achievements.bestSessionScore = pct;
        saveProgressData();
        // The first round ever beats nothing; only a real record is news.
        if (previousBest > 0) {
            parts.push(`<span class="gam-badge">Neue Bestleistung: ${pct} %</span>`);
        }
    }

    // The bigger shows are for real milestones: a mastered deck, or a strong
    // round — and only after the results have appeared.
    if (earned.length > 0) later(() => triggerConfetti('grand'), RESULTS_BEAT_MS);
    else if (totalAnswered > 0 && pct >= 80) {
        later(() => triggerConfetti('celebrate'), RESULTS_BEAT_MS);
    }

    if (parts.length > 0) {
        el.innerHTML = parts.join('');
        el.classList.remove('hidden');
    } else {
        el.classList.add('hidden');
        el.innerHTML = '';
    }
}

/**
 * One line above the decks: what sits, the Lernstand, the way to the details.
 */
function renderMenuSummary() {
    const el = document.querySelector('#menu-summary');
    if (!el) return;
    const allDecks = Object.keys(savedDecks);
    if (allDecks.length === 0) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    const { percent, attempted, total } = computeDeckKnowledge(allDecks);
    const sitting = countLevels(cardKeysOf(allDecks)).levels[3];
    const facts =
        attempted === 0
            ? 'Noch nichts geübt'
            : `<strong>${sitting}</strong> von ${total} Karten sitzen, Lernstand <strong>${percent} %</strong>`;
    el.innerHTML = `
        <p>${facts}</p>
        <button type="button" class="push-quiet" id="open-progress">Fortschritt</button>
    `;
    const button = el.querySelector('#open-progress');
    button.prepend(globalThis.symbols.icon('bars', 18));
    button.addEventListener('click', () => openProgressView('overview'));
    el.classList.remove('hidden');
}

/**
 * Open the Fortschritt hub on the given tab (overview = stats, manage = SR
 * card management). Single entry point for both — replaces the old separate
 * "SR verwalten" view.
 * @param {'overview'|'manage'} [tab]
 */
function openProgressView(tab = 'overview') {
    const savedDecksContainer = document.querySelector('#saved-decks-container');
    const uploadSection = document.querySelector('.upload-section');
    progressView.classList.remove('hidden');
    savedDecksContainer.classList.add('hidden');
    if (uploadSection) uploadSection.classList.add('hidden');
    setHeader('Fortschritt');
    switchHubTab(tab);
}

/**
 * Switch between the hub's "Übersicht" and "Karten verwalten" tabs.
 * @param tab
 */
function switchHubTab(tab) {
    const isManage = tab === 'manage';
    hubOverview.classList.toggle('hidden', isManage);
    hubManage.classList.toggle('hidden', !isManage);
    for (const t of document.querySelectorAll('.hub-tab')) {
        const active = t.dataset.tab === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
    }
    if (isManage) displaySpacedRepetitionBuckets();
    else renderProgressView();
}

/** Close the hub and return to the deck-picker menu (soft close, no reload). */
function closeProgressView() {
    const savedDecksContainer = document.querySelector('#saved-decks-container');
    const uploadSection = document.querySelector('.upload-section');
    progressView.classList.add('hidden');
    savedDecksContainer.classList.remove('hidden');
    if (uploadSection) uploadSection.classList.remove('hidden');
    setHeader('Lernkarten');
    displaySavedDecks(deckSearchInput.value);
}

/**
 * Choose whose progress is shown: everything, or one deck.
 * @param {Array<object>} topics
 * @param {string} activeKey
 * @returns {string} trusted markup
 */
function progressScopeSelector(topics, activeKey) {
    if (topics.length < 2) return '';
    const chip = (key, label) => {
        const active = key === activeKey;
        return `<button type="button" class="scope-chip${active ? ' active' : ''}"
            role="tab" aria-selected="${active}" data-scope="${encodeURIComponent(key)}">
            <span class="scope-chip-label">${sanitizeHTML(label)}</span>
        </button>`;
    };
    const chips = [chip('__all__', 'Alle'), ...topics.map((t) => chip(t.key, t.title))];
    return `<div class="progress-scope" role="tablist" aria-label="Fortschritt nach Deck">${chips.join('')}</div>`;
}

/**
 * Trend points (date + averaged Lernstand) for a scoped set of decks, drawn
 * from the per-deck values stored in each daily snapshot. Mirrors the global
 * `lernstandHistory` shape so `progressTrend` can render it unchanged.
 * @param {string[]} deckNames
 * @returns {Array<{date:string, overallPercent:number}>}
 */
function scopedTrendPoints(deckNames) {
    const points = [];
    for (const snap of lernstandHistory) {
        const vals = deckNames.map((d) => snap.perDeck?.[d]).filter((v) => typeof v === 'number');
        if (vals.length > 0) {
            points.push({
                date: snap.date,
                overallPercent: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
            });
        }
    }
    return points;
}

/** Build the whole progress page into #progress-content and wire its controls. */
function renderProgressView() {
    const topics = [...buildTopics().values()].sort((a, b) => a.title.localeCompare(b.title, 'de'));
    // Resolve the active scope; fall back to "Gesamt" if its deck/topic is gone.
    const activeTopic = topics.find((t) => t.key === progressScopeKey);
    if (progressScopeKey !== '__all__' && !activeTopic) progressScopeKey = '__all__';
    const isAll = progressScopeKey === '__all__';
    const scopeDecks = isAll ? Object.keys(savedDecks) : activeTopic.decks;
    // SR-data filter: undefined keeps the exact library-wide behaviour (incl. any
    // orphaned entries); a deck array scopes everything to the selected deck.
    const srScope = isAll ? undefined : scopeDecks;

    const overall = computeDeckKnowledge(scopeDecks);
    const cal = computeCalibration(srScope);
    const trendPoints = isAll ? lernstandHistory : scopedTrendPoints(scopeDecks);
    const content = document.querySelector('#progress-content');

    const scopeCaption =
        isAll || !activeTopic.subtitle
            ? ''
            : `<p class="progress-scope-caption">${sanitizeHTML(activeTopic.subtitle)}</p>`;

    const target = masteryTargetPercent(scopeDecks);
    content.innerHTML = `
        ${progressScopeSelector(topics, progressScopeKey)}
        ${scopeCaption}
        <section class="progress-section">
            <div class="goal-head">
                <h2>Lernstand</h2>
                <p class="goal-now">${overall.percent} %</p>
            </div>
            ${goalBarHTML(overall.percent, target)}
            <p>${overall.attempted} von ${overall.total} Karten geübt</p>
            ${progressExam(scopeDecks, isAll)}
        </section>
        <section class="progress-section"><h2>Lernstand nach jeder Runde</h2>${progressTrend(trendPoints, target)}</section>
        <section class="progress-section"><h2>So fest sitzen deine Karten</h2><div id="progress-levels"></div></section>
        <section class="progress-section"><h2>Das wackelt am meisten</h2>${progressWeakSpots(scopeDecks)}</section>
        <section class="progress-section"><h2>Selbsteinschätzung</h2>${progressReliability(cal)}</section>
        <section class="progress-section"><h2>Erfolge</h2>${progressAchievements(cal, srScope)}</section>
        <section class="progress-section"><h2>Letzte Runden</h2>${progressSessions(srScope)}</section>
    `;
    renderLevelList(content.querySelector('#progress-levels'), countLevels(cardKeysOf(scopeDecks)));

    const scopeBar = content.querySelector('.progress-scope');
    if (scopeBar) {
        scopeBar.addEventListener('click', (e) => {
            const chip = e.target.closest('.scope-chip');
            if (!chip) return;
            const key = decodeURIComponent(chip.dataset.scope);
            if (key === progressScopeKey) return;
            progressScopeKey = key;
            renderProgressView();
        });
    }

    const examInput = content.querySelector('#exam-date-input');
    if (examInput) {
        examInput.addEventListener('change', () => {
            examDate = examInput.value || null;
            if (examDate) persistToStorage('examDate', examDate);
            else localStorage.removeItem('examDate');
            renderProgressView();
        });
    }
    const studyWeakest = content.querySelector('#study-weakest');
    if (studyWeakest) {
        studyWeakest.addEventListener('click', () => {
            startCategoryFocus(JSON.parse(decodeURIComponent(studyWeakest.dataset.groups)));
        });
    }
}

/**
 * The bar of all cards with one line per level: sign, word, number.
 * @param {HTMLElement} el
 * @param {{levels: number[], fresh: number, total: number}} count
 */
function renderLevelList(el, count) {
    const bar = document.createElement('div');
    bar.className = 'level-bar';
    drawLevelBar(bar, count);

    const list = document.createElement('ul');
    list.className = 'level-list';
    const entry = (mark, word, n) => {
        const item = document.createElement('li');
        const wordEl = document.createElement('span');
        wordEl.textContent = word;
        const number = document.createElement('strong');
        number.textContent = String(n);
        item.append(mark, wordEl, number);
        list.append(item);
    };
    for (const level of [3, 2, 1, 0]) {
        entry(globalThis.symbols.levelMark(level, 24), LEVEL_WORDS[level], count.levels[level]);
    }
    const blank = document.createElement('span');
    blank.className = 'level-new';
    entry(blank, 'Noch neu', count.fresh);
    el.append(bar, list);
}

/**
 * The level that a share of knowledge stands for, e.g. of a whole topic.
 * @param {number} percent
 * @param {number} [target]
 * @returns {0|1|2|3}
 */
function percentLevel(percent, target = MASTERY_TARGET) {
    if (percent >= target) return 3;
    if (percent >= 60) return 2;
    return percent >= 30 ? 1 : 0;
}

/**
 * Lernstand after every round, towards the goal.
 * @param {Array<{date: string, overallPercent: number}>} points
 * @param {number} target - percent
 * @returns {string} trusted markup
 */
function progressTrend(points, target) {
    if (points.length < 2) {
        return '<p class="progress-empty">Nach deiner zweiten Runde wächst hier deine Kurve.</p>';
    }
    const n = points.length;
    const x = (i) => (i * 100) / (n - 1);
    const line = points
        .map(
            (p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${(100 - trendValue(p)).toFixed(1)}`
        )
        .join(' ');
    // Dots only while they stay apart; the line alone carries a long history.
    const dots =
        n > 16
            ? ''
            : points
                  .map(
                      (p, i) =>
                          `<span class="trend-dot" style="left:${x(i).toFixed(2)}%;top:${100 - trendValue(p)}%" title="${trendDay(p)} ${trendValue(p)} %"></span>`
                  )
                  .join('');
    const last = trendValue(points.at(-1));
    return `
        <div class="progress-trend-wrap" role="img" aria-label="Lernstand von ${trendValue(points[0])} auf ${last} Prozent, Ziel ${target} Prozent">
            <div class="trend-goal" style="top:${100 - target}%"><span>Ziel ${target} %</span></div>
            <svg class="progress-trend" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path class="trend-line" d="${line}" vector-effect="non-scaling-stroke"></path>
            </svg>
            ${dots}
            <span class="trend-last" style="top:${100 - last}%">${last} %</span>
        </div>
        <div class="progress-trend-labels"><span>${trendDay(points[0])}</span><span>${trendDay(points.at(-1))}</span></div>`;
}

/**
 * @param {{overallPercent: number}} point
 * @returns {number} 0–100
 */
function trendValue(point) {
    return Math.max(0, Math.min(100, Number(point.overallPercent) || 0));
}

/**
 * @param {{date: string}} point - ISO day
 * @returns {string} e.g. "17.12."
 */
function trendDay(point) {
    const [, month, day] = String(point.date).slice(0, 10).split('-');
    return `${Number(day)}.${Number(month)}.`;
}

/**
 * How often "Unsicher", "Mittel" and "Sicher" turned out right.
 * @param {ReturnType<typeof computeCalibration>} cal
 * @returns {string} trusted markup
 */
function progressReliability(cal) {
    if (cal.pairs === 0) {
        return calibrationMode
            ? '<p class="progress-empty">Tippe vor dem Aufdecken auf „Unsicher“, „Mittel“ oder „Sicher“. Dann siehst du hier, wie gut du dich selbst kennst.</p>'
            : '<p class="progress-empty">Schalte in der Deck-Auswahl die Frage „Wie sicher bist du?“ ein. Dann siehst du hier, wie gut du dich selbst kennst.</p>';
    }
    const labels = { 1: 'Unsicher', 2: 'Mittel', 3: 'Sicher' };
    const rows = cal.byLevel
        .filter((l) => l.count > 0)
        .map((l) => {
            const accuracy = l.accuracy ?? 0;
            return `<div class="reliability-row">
                <span class="reliability-label">${labels[l.level]}</span>
                <span class="reliability-bar"><span class="reliability-fill" style="width:${accuracy}%"></span></span>
                <span class="reliability-val">${accuracy} % richtig</span>
            </div>`;
        })
        .join('');
    const sure = cal.byLevel[2];
    const sentence =
        sure.count >= 5
            ? `<p class="reliability-summary">Wenn du „Sicher“ sagst, stimmt es in <strong>${Math.round((sure.accuracy ?? 0) / 10)} von 10</strong> Fällen.</p>`
            : '';
    return `${rows}${sentence}`;
}

/**
 * Lernstand per category across the given decks — the level a student can act
 * on ("Subnetting sitzt noch nicht"), where one library deck is often the only
 * deck they have. Categories merge across the files of one topic (a library
 * archive) but not across topics; uncategorised cards form one group per topic.
 * Unattempted cards count as 0, as in computeDeckKnowledge.
 * @param {string[]} deckNames
 * @returns {Array<{topic: string, cat: string, decks: string[], percent: number, attempted: number, total: number}>}
 */
function computeCategoryKnowledge(deckNames) {
    const groups = new Map();
    for (const deckName of deckNames) {
        const deck = savedDecks[deckName];
        const topic = (deck?.meta?.name && String(deck.meta.name).trim()) || deckName;
        for (const card of deck?.cards || []) {
            if (!isPoolOnlyIdentify(card)) addToCategoryGroups(groups, topic, deckName, card);
        }
    }
    return [...groups.values()].map((g) => ({
        topic: g.topic,
        cat: g.cat,
        decks: [...g.decks],
        percent: g.total > 0 ? Math.round((g.sum / g.total) * 100) : 0,
        attempted: g.attempted,
        total: g.total,
    }));
}

/**
 * The categories a card is filed under; uncategorised cards share one.
 * @param {object} card
 * @returns {string[]}
 */
function cardCategories(card) {
    return card.categories?.length > 0 ? card.categories : ['__uncategorized__'];
}

/**
 * Count one card into each of its category groups (see computeCategoryKnowledge).
 * @param {Map<string, object>} groups
 * @param {string} topic
 * @param {string} deckName
 * @param {object} card
 */
function addToCategoryGroups(groups, topic, deckName, card) {
    const data = spacedRepetitionData[`${deckName}|||${card.question}`];
    const tried = Boolean(data?.history?.length);
    for (const cat of cardCategories(card)) {
        const key = `${topic}\u0000${cat}`;
        let g = groups.get(key);
        if (!g) {
            g = { topic, cat, decks: new Set(), sum: 0, attempted: 0, total: 0 };
            groups.set(key, g);
        }
        g.decks.add(deckName);
        g.total++;
        if (tried) {
            g.attempted++;
            g.sum += cardKnowledge(data);
        }
    }
}

/**
 * Weakest practised categories first, with a one-tap drill-in for the lowest
 * three that are still below the mastery target.
 * @param {string[]} allDecks
 */
function progressWeakSpots(allDecks) {
    const groups = computeCategoryKnowledge(allDecks).filter((g) => g.attempted > 0);
    if (groups.length === 0) return '<p class="progress-empty">Noch keine geübten Karten.</p>';
    const manyTopics = new Set(groups.map((g) => g.topic)).size > 1;
    const label = (g) => {
        if (g.cat === '__uncategorized__') return manyTopics ? g.topic : 'Allgemein';
        return manyTopics ? `${g.topic}: ${g.cat}` : g.cat;
    };
    const arr = groups.sort((a, b) => a.percent - b.percent).slice(0, 6);
    const rows = arr
        .map(
            (g) => `<div class="weakspot-row">
            ${globalThis.symbols.levelMark(percentLevel(g.percent, masteryTargetPercent(g.decks)), 24).outerHTML}
            <span class="weakspot-name">${sanitizeHTML(label(g))}</span>
            <strong>${g.percent} %</strong>
        </div>`
        )
        .join('');
    const weakest = arr
        .filter((g) => g.percent < masteryTargetPercent(g.decks))
        .slice(0, 3)
        .map((g) => ({ decks: g.decks, cat: g.cat }));
    // When the drill-in covers every listed category, "the weakest" is moot.
    let btnLabel = `Die ${weakest.length} schwächsten Themen üben`;
    if (weakest.length === groups.length) btnLabel = 'Diese Karten üben';
    else if (weakest.length === 1) btnLabel = 'Schwächstes Thema üben';
    const btn =
        weakest.length > 0
            ? `<button type="button" class="push" id="study-weakest" data-groups="${encodeURIComponent(JSON.stringify(weakest))}">${btnLabel}</button>`
            : '';
    return `<div class="weakspot-list">${rows}</div>${btn}`;
}

/**
 * Earned milestones as calm text pills (no emoji).
 * @param {{pairs:number, percent:number|null}} cal
 * @param {string[]} [deckNames] When given, scope mastery pills to these decks
 *   and drop the library-wide calibration/best-session pills (those only make
 *   sense in the "Gesamt" view).
 */
function progressAchievements(cal, deckNames) {
    const scoped = deckNames ? new Set(deckNames) : null;
    const badges = [];
    for (const d of Object.keys(achievements.deckMastered || {})) {
        if (!savedDecks[d]) continue;
        if (scoped && !scoped.has(d)) continue;
        badges.push(`<span class="achv">Gemeistert: ${sanitizeHTML(deckLabel(d))}</span>`);
    }
    if (!scoped) {
        if (cal.pairs >= 10 && cal.percent !== null && cal.percent >= 80) {
            badges.push(`<span class="achv">Du schätzt dich gut ein: ${cal.percent} %</span>`);
        }
        if (achievements.bestSessionScore > 0) {
            badges.push(
                `<span class="achv">Beste Runde: ${achievements.bestSessionScore} % richtig</span>`
            );
        }
    }
    if (badges.length === 0) {
        return `<p class="progress-empty">Dein erster Erfolg: ein Deck mit Lernstand ${MASTERY_TARGET} %.</p>`;
    }
    return `<div class="achv-list">${badges.join('')}</div>`;
}

/**
 * Recent session log.
 * @param {string[]} [deckNames] When given, only sessions that touched one of
 *   these decks are listed (the per-deck scope).
 */
function progressSessions(deckNames) {
    const scoped = deckNames ? new Set(deckNames) : null;
    let sessions = [...sessionHistory].reverse();
    if (scoped) {
        sessions = sessions.filter((s) => (s.deckNames || []).some((d) => scoped.has(d)));
    }
    if (sessions.length === 0) {
        return '<p class="progress-empty">Noch keine Runde gespielt.</p>';
    }
    const confLabels = ['', 'niedrig', 'mittel', 'hoch'];
    const rows = sessions
        .slice(0, 10)
        .map((s) => {
            const d = new Date(s.endedAt);
            const when =
                d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) +
                ' ' +
                d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
            const conf =
                typeof s.avgConfidence === 'number'
                    ? `, Sicherheit ${confLabels[Math.round(s.avgConfidence)] ?? ''}`
                    : '';
            return `<div class="session-row">
                <span class="session-date">${when}</span>
                <span class="session-decks">${sanitizeHTML(sessionDecksLabel(s.deckNames))}</span>
                <span class="session-meta">${formatCardCount(Number(s.cardsAnswered) || 0)}, ${Number(s.avgScore) || 0} %${conf}</span>
            </div>`;
        })
        .join('');
    return `<div class="session-list">${rows}</div>`;
}

/**
 * Deck titles of a logged session; a stage practice ("SR Buckets") reads as
 * "Wiederholung", like its session title.
 * @param {string[]} [deckNames]
 * @returns {string}
 */
function sessionDecksLabel(deckNames) {
    const titles = (deckNames || []).map((d) => {
        if (d === 'SR Buckets') return 'Wiederholung';
        return savedDecks[d] ? deckDisplayTitle(d) : d;
    });
    return [...new Set(titles)].join(', ');
}

/**
 * Optional exam-date countdown + date picker. The exam date is a single,
 * library-wide setting, so the picker is only shown in the "Gesamt" view; the
 * countdown still appears per deck, reporting that deck's Lernstand.
 * @param {string[]} allDecks Decks the reported Lernstand is computed over.
 * @param {boolean} [includePicker] Render the date input (global view only).
 */
function progressExam(allDecks, includePicker = true) {
    const overall = computeDeckKnowledge(allDecks);
    let countdown = '';
    if (examDate) {
        const days = daysUntil(examDate);
        const lernstand = `, Lernstand <strong>${overall.percent} %</strong>`;
        let when;
        if (days < 0) when = 'Der Prüfungstermin liegt in der Vergangenheit.';
        else if (days === 0) when = `<strong>Heute</strong> ist die Prüfung${lernstand}`;
        else if (days === 1) when = `<strong>Morgen</strong> ist die Prüfung${lernstand}`;
        else when = `Noch <strong>${days}</strong> Tage bis zur Prüfung${lernstand}`;
        countdown = `<div class="exam-countdown">${when}</div>`;
    }
    const picker = includePicker
        ? `<label class="exam-input-row">Prüfungstermin (optional):
            <input type="date" id="exam-date-input" value="${examDate || ''}">
        </label>`
        : '';
    return `${countdown}${picker}`;
}

/**
 * Calendar days from today to a YYYY-MM-DD date (0 = today, 1 = tomorrow,
 * negative = past), counted in local days — not 24-hour spans, which said
 * "noch 1 Tag" on the day of the exam itself.
 * @param {string} isoDay
 * @returns {number}
 */
function daysUntil(isoDay) {
    const [y, m, d] = isoDay.split('-').map(Number);
    const target = Date.UTC(y, m - 1, d);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86_400_000);
}

/**
 * Start a focused session on the cards of the given categories (the weak-spot
 * drill-in). A card in two of them is asked once.
 * @param {Array<{decks: string[], cat: string}>} groups
 */
function startCategoryFocus(groups) {
    const picked = new Map();
    for (const { decks, cat } of groups) {
        for (const deckName of decks) {
            const inCategory = (savedDecks[deckName]?.cards || []).filter(
                (card) => !isPoolOnlyIdentify(card) && cardCategories(card).includes(cat)
            );
            for (const card of inCategory) {
                const withSource = { ...card, sourceDeck: deckName };
                picked.set(getCardKey(withSource), withSource);
            }
        }
    }
    const merged = [...picked.values()];
    if (merged.length === 0) return;
    studyMode = 'spaced-repetition';
    activeDecks = [...new Set(merged.map((c) => c.sourceDeck))];
    updateAppTitle(activeDecks);
    deckStats = {};
    for (const deckName of activeDecks) {
        const total = merged.filter((c) => c.sourceDeck === deckName).length;
        deckStats[deckName] = { correct: 0, incorrect: 0, total };
    }
    closeProgressView();
    initializeQuiz(merged);
}

// Expose the pure, side-effect-free helpers for unit testing under node:test.
// No-op in the browser (and in the inlined production build), where `module`
// is undefined — so this stays invisible to end users.
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        projectSR,
        filedUnder,
        rewordedQuestions,
        cardKnowledge,
        cardLevel,
        percentLevel,
        plainExplanation,
        scoreMultipleChoice,
        normalizeAnswer,
        textAnswersAccepted,
        answerMatchSegments,
        dedupeCardsByQuestion,
        validateCards,
        cardType,
        cardCode,
        cardCodeLanguage,
        highlightedCode,
        canonicalLabel,
        acceptedAnswers,
        identifyRecallSplit,
        recallPartAccepted,
        foldIdentitySet,
        isSafeMediaSrc,
        isPoolOnlyIdentify,
        sanitizeBackup,
        sanitizeLernstandHistory,
        sanitizeSessionHistory,
        sanitizeAchievements,
        sanitizeSRData,
        daysUntil,
        pairsAsText,
        tidyDecks,
        localDay,
        csvCell,
        csvRow,
        ankiLine,
        SR_STEP_MINUTES,
        SR_PASS_SCORE,
        SR_FAIL_SCORE,
        MASTERY_TARGET,
        MASTERY_TARGET_IDENTIFY,
    };
}
