'use strict';

/**
 * Unit tests for the pure, side-effect-free helpers in cards.js.
 * Run with `npm test` (node --test). cards.js guards its browser-only top-level
 * code, so it can be require()'d here without a DOM.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { codeParts, textWithoutMarks } = require('../sanitize.js');

const {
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
} = require('../cards.js');

// A tiny but structurally valid inline image data URI for media tests.
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

test('projectSR: a confirmed right answer jumps two ladder steps, a single one goes one', () => {
    assert.deepEqual(projectSR(0, 1, true), { step: 2, waitMinutes: SR_STEP_MINUTES[2] });
    assert.deepEqual(projectSR(0, 1), { step: 1, waitMinutes: SR_STEP_MINUTES[1] });
});

test('projectSR: a pass advances one step', () => {
    assert.deepEqual(projectSR(1, SR_PASS_SCORE), { step: 2, waitMinutes: SR_STEP_MINUTES[2] });
});

test('projectSR: partial recall keeps the step but reviews sooner', () => {
    const result = projectSR(3, 0.6);
    assert.equal(result.step, 3);
    assert.ok(result.waitMinutes < SR_STEP_MINUTES[3]);
    assert.ok(result.waitMinutes >= SR_STEP_MINUTES[0]);
});

test('projectSR: a fail resets to the first step', () => {
    assert.deepEqual(projectSR(5, 0.2), { step: 0, waitMinutes: SR_STEP_MINUTES[0] });
});

test('projectSR: advancing never exceeds the last step', () => {
    const last = SR_STEP_MINUTES.length - 1;
    assert.equal(projectSR(last, 1).step, last);
});

test('scoreMultipleChoice: exact set match scores 1', () => {
    assert.equal(scoreMultipleChoice([0, 2, 4], [0, 2, 4]), 1);
});

test('scoreMultipleChoice: selecting nothing when nothing is correct scores 1', () => {
    assert.equal(scoreMultipleChoice([], []), 1);
});

test('scoreMultipleChoice: a single-correct question with one extra wrong tick is penalised', () => {
    // Old per-option scheme gave 4/5 = 0.8 (a pass); Jaccard gives 1/2 = 0.5.
    assert.equal(scoreMultipleChoice([2], [2, 0]), 0.5);
    assert.ok(scoreMultipleChoice([2], [2, 0]) < SR_PASS_SCORE);
});

test('scoreMultipleChoice: missing a required option lowers the score', () => {
    assert.equal(scoreMultipleChoice([0, 1], [0]), 0.5);
});

test('scoreMultipleChoice: selecting nothing scores 0', () => {
    assert.equal(scoreMultipleChoice([1], []), 0);
});

test('normalizeAnswer: case, whitespace and trailing punctuation are ignored', () => {
    assert.equal(normalizeAnswer('Berlin.'), normalizeAnswer('berlin'));
    assert.equal(normalizeAnswer('  der   Bundestag '), 'der bundestag');
    assert.equal(normalizeAnswer('Was?!'), 'was');
});

test('normalizeAnswer: tolerates non-strings', () => {
    assert.equal(normalizeAnswer(), '');
    assert.equal(normalizeAnswer(null), '');
});

test('textAnswersAccepted: answer plus per-card accept alternatives', () => {
    const card = {
        answer: 'return wert >= unten and wert <= oben',
        accept: ['return wert <= oben and wert >= unten', '', 42],
    };
    const acc = textAnswersAccepted(card);
    assert.ok(acc.has(normalizeAnswer('return wert >= unten and wert <= oben')));
    assert.ok(acc.has(normalizeAnswer('Return  wert <= oben and wert >= unten')));
    assert.ok(!acc.has(normalizeAnswer('return wert <= oben and wert >= untern')));
    assert.equal(acc.size, 2);
    assert.equal(textAnswersAccepted({ answer: 'Berlin' }).size, 1);
});

const hits = (answer, typed) =>
    answerMatchSegments(answer, typed)
        .filter((seg) => seg.hit)
        .map((seg) => seg.text);

test('answerMatchSegments: marks the typed words and rejoins to the answer', () => {
    const answer = 'Mind. 4 GB RAM, 64 GB Speicher und TPM 2.0.';
    const segments = answerMatchSegments(answer, 'tpm 2.0, 4gb ram');
    assert.equal(segments.map((seg) => seg.text).join(''), answer);
    assert.deepEqual(hits(answer, 'TPM 2.0, 4 GB RAM'), ['4 GB RAM', 'GB', 'TPM 2.0']);
});

test('answerMatchSegments: shared stems and umlaut spellings count', () => {
    assert.deepEqual(hits('Dynamic Host Configuration Protocol', 'dynamic host config'), [
        'Dynamic Host Configuration',
    ]);
    assert.deepEqual(hits('Der Schlüssel wird übertragen', 'Schluessel-Uebertragung'), [
        'Schlüssel',
        'übertragen',
    ]);
});

test('answerMatchSegments: filler words, single letters and near names do not count', () => {
    assert.deepEqual(hits('Der Netzwerk-Switch und ein Router', 'der die und ein a netzteil'), []);
    assert.deepEqual(hits('Berlin', ''), []);
    assert.deepEqual(answerMatchSegments('', 'x'), []);
});

test('dedupeCardsByQuestion: duplicate questions collapse, last content wins', () => {
    const cards = [
        { question: 'Q1', answer: 'old' },
        { question: 'Q2', answer: 'keep' },
        { question: 'Q1', answer: 'new' },
    ];
    const result = dedupeCardsByQuestion(cards);
    assert.equal(result.length, 2);
    const q1 = result.find((c) => c.question === 'Q1');
    assert.equal(q1.answer, 'new');
});

test('validateCards: keeps valid shapes, drops invalid, then de-duplicates', () => {
    const cards = [
        { question: 'Text', answer: 'A' },
        { question: 'NoAnswer' },
        { question: 'MC', options: ['a', 'b'], correct: [0] },
        { question: 'BadMC', options: ['a'], correct: [5] },
        { question: 'Text', answer: 'A2' }, // duplicate question, newer
    ];
    const result = validateCards(cards);
    const questions = result.map((c) => c.question).sort();
    assert.deepEqual(questions, ['MC', 'Text']);
    assert.equal(result.find((c) => c.question === 'Text').answer, 'A2');
});

test('cardLevel: one scale for the round bar, the card box and "x von y sitzen"', () => {
    // What a single answer does, from the ladder step it leads to (projectSR).
    const after = (score, selfRated) =>
        cardLevel({ history: [score], step: projectSR(0, score, selfRated).step });
    assert.equal(after(0), 0, 'Nochmal → Üben');
    assert.equal(after(0.6), 1, 'Schwer → Wackelt');
    assert.equal(after(0.85), 2, 'Gut → Fast');
    assert.equal(after(1, true), 3, 'Einfach → Sitzt');
    assert.equal(after(1), 2, 'right once, checked by the app → Fast');
    const { step } = projectSR(projectSR(0, 1).step, 1, true);
    assert.equal(cardLevel({ history: [1, 1], step }), 3, 'right twice in a row → Sitzt');

    assert.equal(cardLevel({ history: [0, 1], step: 2 }), 2, 'wrong before, right now → Fast');
    assert.equal(cardLevel({ history: [1, 1, 0], step: 0 }), 0, 'wrong now → Üben');
    assert.equal(cardLevel({ history: [] }), null, 'never practised');
    assert.equal(cardLevel(), null);
});

test('filedUnder: a card moved by hand lands on the level that was picked', () => {
    for (const history of [[], [0, 0, 0], [1, 1, 1]]) {
        for (const level of [0, 1, 2, 3]) {
            const data = { history, step: 4, confHistory: [3] };
            const moved = { ...data, ...filedUnder(data, level) };
            assert.equal(cardLevel(moved), level);
            assert.equal(moved.confHistory.length, moved.history.length);
        }
    }
});

test('rewordedQuestions: the same answers under a new question, only if unambiguous', () => {
    const before = [
        { question: 'Nennen Sie zwei Farben.', answer: 'Rot, Blau' },
        { question: 'Bleibt', answer: '1' },
        { question: 'Ja oder nein A?', options: ['ja', 'nein'], correct: [0] },
        { question: 'Ja oder nein B?', options: ['ja', 'nein'], correct: [0] },
        { question: 'Fällt weg', answer: 'x' },
    ];
    const after = [
        { question: 'Nenne zwei Farben.', answer: 'Rot, Blau' },
        { question: 'Bleibt', answer: '1' },
        { question: 'Ja oder nein C?', options: ['ja', 'nein'], correct: [0] },
        { question: 'Ganz neu', answer: 'y' },
    ];
    assert.deepEqual(rewordedQuestions(before, after), [
        ['Nennen Sie zwei Farben.', 'Nenne zwei Farben.'],
    ]);
});

test('percentLevel: the goal is the border to "sitzt"', () => {
    assert.deepEqual(
        [0, 29, 30, 59, 60, 84, 85].map((p) => percentLevel(p)),
        [0, 0, 1, 1, 2, 2, 3]
    );
});

test('plainExplanation: drops a leading verdict, the row shows it already', () => {
    assert.equal(plainExplanation('Falsch: das ist Layer 2.'), 'Das ist Layer 2.');
    assert.equal(plainExplanation('Richtig – 48 Bit.'), '48 Bit.');
    assert.equal(
        plainExplanation('Richtige Maske, falsches Netz.'),
        'Richtige Maske, falsches Netz.'
    );
});

test('cardKnowledge: empty history is zero, strong history is high', () => {
    assert.equal(cardKnowledge({ history: [] }), 0);
    assert.equal(cardKnowledge(null), 0);
    const strong = cardKnowledge({ history: [1, 1, 1], step: 4 });
    assert.ok(strong >= 0.8, `expected strong knowledge, got ${strong}`);
    const weak = cardKnowledge({ history: [0, 0, 0], step: 0 });
    assert.ok(weak < strong);
});

// ---------------------------------------------------------------------------
// Identify card type
// ---------------------------------------------------------------------------

test('cardType: explicit type wins; legacy shapes still infer correctly', () => {
    assert.equal(cardType({ type: 'identify', labels: { name: 'X' }, media: IMG }), 'identify');
    assert.equal(cardType({ type: 'IDENTIFY' }), 'identify'); // case-insensitive
    // Back-compat: no type field → infer from shape exactly as before.
    assert.equal(cardType({ question: 'Q', pairs: [] }), 'matching');
    assert.equal(cardType({ question: 'Q', options: ['a'], correct: [0] }), 'mc');
    assert.equal(cardType({ question: 'Q', answer: 'A' }), 'text');
    // Shape fallback for identify (labels + media, no explicit type).
    assert.equal(cardType({ labels: { name: 'X' }, media: IMG }), 'identify');
});

test('isSafeMediaSrc: allows what the CSP loads (data URIs, same-origin paths)', () => {
    assert.ok(isSafeMediaSrc(IMG));
    // Any image subtype is accepted, not just PNG — photos should be provided as
    // webp/jpeg (far smaller than PNG) to stay under the localStorage quota.
    assert.ok(isSafeMediaSrc('data:image/webp;base64,AAAA'));
    assert.ok(isSafeMediaSrc('data:image/jpeg;base64,AAAA'));
    assert.ok(isSafeMediaSrc('data:image/jpg;base64,AAAA'));
    // Images hosted next to the app (same origin, allowed by img-src 'self').
    assert.ok(isSafeMediaSrc('decks/media/berlin.webp'));
    assert.ok(isSafeMediaSrc('decks/media/Mona%20Lisa.JPG'));
    // Remote images are blocked by the CSP and would leak IPs — rejected.
    assert.ok(!isSafeMediaSrc('https://example.com/a.png'));
    assert.ok(!isSafeMediaSrc('//example.com/a.png'));
    assert.ok(!isSafeMediaSrc('/etc/a.png'));
    assert.ok(!isSafeMediaSrc('decks/../../other-app/a.png'));
    assert.ok(!isSafeMediaSrc('decks/media/notes.txt'));
    assert.ok(!isSafeMediaSrc('javascript:alert(1)'));
    assert.ok(!isSafeMediaSrc('data:text/html;base64,AAAA'));
    assert.ok(!isSafeMediaSrc(''));
    assert.ok(!isSafeMediaSrc(null));
});

test('sanitizeBackup: keeps valid data, drops malformed and hostile values', () => {
    const clean = sanitizeBackup({
        flashcardDecks: {
            good: { cards: [{ question: 'Q', answer: 'A' }], meta: { name: 'Topic' } },
            broken: { cards: 'nope' },
            empty: { cards: [{ foo: 1 }] },
        },
        spacedRepetitionData: {
            'good|||Q': { step: 2, history: [1, 'x', 0.5], nextReview: '2026-01-01T00:00:00Z' },
            nokey: { step: 1 },
            'good|||R': { step: 99, interval: 3, nextReview: 'garbage' },
        },
        lernstandHistory: [
            { date: '2026-09-01', overallPercent: 40, perDeck: { good: 40, bad: '<b>' } },
            { date: '2026-<img src=x onerror=alert(1)>', overallPercent: 50 },
        ],
        sessionHistory: [
            { endedAt: '2026-09-01T10:00:00Z', cardsAnswered: '<img src=x>', avgScore: 80 },
            { endedAt: 'not a date' },
        ],
        achievements: { deckMastered: { good: '2026-09-01', bad: 5 }, bestSessionScore: 'x' },
        examDate: '"><script>',
    });
    assert.deepEqual(Object.keys(clean.flashcardDecks), ['good']);
    assert.equal(clean.droppedDecks, 2);
    assert.deepEqual(Object.keys(clean.spacedRepetitionData), ['good|||Q', 'good|||R']);
    assert.deepEqual(clean.spacedRepetitionData['good|||Q'].history, [1, 0.5]);
    assert.equal(clean.spacedRepetitionData['good|||R'].step, undefined);
    assert.equal(clean.spacedRepetitionData['good|||R'].interval, 3);
    assert.equal(clean.spacedRepetitionData['good|||R'].nextReview.getTime(), 0, 'due now');
    assert.equal(clean.lernstandHistory.length, 1);
    assert.deepEqual(clean.lernstandHistory[0].perDeck, { good: 40 });
    assert.equal(clean.sessionHistory.length, 1);
    assert.equal(clean.sessionHistory[0].cardsAnswered, 0);
    assert.deepEqual(clean.achievements, {
        deckMastered: { good: '2026-09-01' },
        bestSessionScore: 0,
    });
    assert.equal(clean.examDate, null);
});

test('sanitize journals: non-arrays become empty instead of breaking the app', () => {
    assert.deepEqual(sanitizeLernstandHistory({ oops: true }), []);
    assert.deepEqual(sanitizeSessionHistory('x'), []);
    assert.deepEqual(sanitizeAchievements(null), { deckMastered: {}, bestSessionScore: 0 });
    assert.deepEqual(sanitizeSRData([1, 2]), {});
});

test('canonicalLabel: joins labelParts in order', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' } };
    const cfg = { labelParts: ['firstName', 'lastName'] };
    assert.equal(canonicalLabel(card, cfg), 'David Adam');
    // Missing parts are skipped, order preserved.
    assert.equal(canonicalLabel({ labels: { lastName: 'Adam' } }, cfg), 'Adam');
});

test('acceptedAnswers: anyPart accepts each part and the full name', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' } };
    const cfg = { labelParts: ['firstName', 'lastName'], accept: 'anyPart' };
    const acc = acceptedAnswers(card, cfg);
    assert.ok(acc.has(normalizeAnswer('David')));
    assert.ok(acc.has(normalizeAnswer('Adam')));
    assert.ok(acc.has(normalizeAnswer('David Adam')));
    assert.ok(!acc.has(normalizeAnswer('Kevin')));
});

test('acceptedAnswers: full only accepts the full name; allParts allows reorder', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' } };
    const full = acceptedAnswers(card, {
        labelParts: ['firstName', 'lastName'],
        accept: 'full',
    });
    assert.ok(full.has(normalizeAnswer('David Adam')));
    assert.ok(!full.has(normalizeAnswer('David')));

    const allParts = acceptedAnswers(card, {
        labelParts: ['firstName', 'lastName'],
        accept: 'allParts',
    });
    assert.ok(allParts.has(normalizeAnswer('David Adam')));
    assert.ok(allParts.has(normalizeAnswer('Adam David')));
    assert.ok(!allParts.has(normalizeAnswer('David')));
});

test('acceptedAnswers: per-card accept overrides add nicknames', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' }, accept: ['Dave'] };
    const acc = acceptedAnswers(card, { labelParts: ['firstName', 'lastName'], accept: 'full' });
    assert.ok(acc.has(normalizeAnswer('Dave')));
});

test('identifyRecallSplit: first part is the answer, the rest is the cue', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' } };
    const cfg = { labelParts: ['firstName', 'lastName'] };
    const split = identifyRecallSplit(card, cfg);
    assert.equal(split.answerKey, 'firstName');
    assert.equal(split.answer, 'David');
    assert.deepEqual(split.cueParts, ['Adam']);
});

test('identifyRecallSplit: null when fewer than two label parts are present', () => {
    // Single-part deck → no cued-recall step.
    assert.equal(identifyRecallSplit({ labels: { name: 'Solo' } }, { labelParts: ['name'] }), null);
    // Two configured parts but only one present on the card.
    assert.equal(
        identifyRecallSplit(
            { labels: { firstName: 'David' } },
            { labelParts: ['firstName', 'lastName'] }
        ),
        null
    );
});

test('recallPartAccepted: accepts the missing part and the full name, not the cue', () => {
    const card = { labels: { firstName: 'David', lastName: 'Adam' }, accept: ['Dave'] };
    const cfg = { labelParts: ['firstName', 'lastName'], accept: 'anyPart' };
    const acc = recallPartAccepted(card, cfg, identifyRecallSplit(card, cfg));
    assert.ok(acc.has(normalizeAnswer('David'))); // the missing first name
    assert.ok(acc.has(normalizeAnswer('David Adam'))); // typing the whole name still counts
    assert.ok(acc.has(normalizeAnswer('Dave'))); // per-card nickname
    // The cue (last name) was handed to the student, so it must NOT be accepted.
    assert.ok(!acc.has(normalizeAnswer('Adam')));
});

test('foldIdentitySet: folds set config and synthesizes the question key', () => {
    const data = {
        set: { labelParts: ['firstName', 'lastName'], prompt: 'Wer?' },
        cards: [
            { type: 'identify', media: IMG, labels: { firstName: 'David', lastName: 'Adam' } },
            { question: 'Plain', answer: 'A' }, // untouched
        ],
    };
    const [id, plain] = foldIdentitySet(data);
    assert.equal(id.question, 'David Adam'); // synthesized from labels
    assert.equal(id.identify.prompt, 'Wer?'); // folded from set
    assert.equal(id.identify.accept, 'anyPart'); // default merged in
    assert.deepEqual(plain, { question: 'Plain', answer: 'A' }); // non-identify unchanged
});

test('validateCards: accepts a folded identify card, rejects broken ones', () => {
    const good = foldIdentitySet({
        set: { labelParts: ['firstName', 'lastName'] },
        cards: [{ type: 'identify', media: IMG, labels: { firstName: 'David', lastName: 'Adam' } }],
    });
    assert.equal(validateCards(good).length, 1);

    // Absent media → kept (pool-only distractor), not rejected.
    const noMedia = foldIdentitySet({
        set: { labelParts: ['name'] },
        cards: [{ type: 'identify', labels: { name: 'X' } }],
    });
    assert.equal(validateCards(noMedia).length, 1);
    assert.ok(isPoolOnlyIdentify(validateCards(noMedia)[0]));

    // Unsafe media → rejected.
    const badMedia = foldIdentitySet({
        set: { labelParts: ['name'] },
        cards: [{ type: 'identify', media: 'javascript:1', labels: { name: 'X' } }],
    });
    assert.equal(validateCards(badMedia).length, 0);

    // No usable label → rejected.
    const noLabel = foldIdentitySet({
        set: { labelParts: ['name'] },
        cards: [{ type: 'identify', media: IMG, labels: { name: '' } }],
    });
    assert.equal(validateCards(noLabel).length, 0);
});

test('pool-only: a media:null identify card is valid but flagged pool-only', () => {
    // A classmate with no photo — kept so its name can be a distractor.
    const folded = foldIdentitySet({
        set: { labelParts: ['firstName', 'lastName'] },
        cards: [
            { type: 'identify', media: null, labels: { firstName: 'Kevin', lastName: 'Engler' } },
        ],
    });
    const valid = validateCards(folded);
    assert.equal(valid.length, 1); // stored (reachable by the pool)
    assert.equal(valid[0].question, 'Kevin Engler'); // still keyed by name
    assert.ok(isPoolOnlyIdentify(valid[0])); // but not quizzable
});

test('isPoolOnlyIdentify: only media-less identify cards qualify', () => {
    assert.ok(isPoolOnlyIdentify({ type: 'identify', media: null, labels: { name: 'X' } }));
    assert.ok(isPoolOnlyIdentify({ type: 'identify', labels: { name: 'X' } })); // media absent
    assert.ok(!isPoolOnlyIdentify({ type: 'identify', media: IMG, labels: { name: 'X' } }));
    assert.ok(!isPoolOnlyIdentify({ question: 'Q', answer: 'A' })); // not identify
});

test('cardCode: keeps indentation, drops trailing blank lines, ignores non-strings', () => {
    assert.equal(cardCode({ code: 'if x:\n    print(x)\n\n' }), 'if x:\n    print(x)');
    assert.equal(cardCode({ code: '   ' }), '');
    assert.equal(cardCode({ code: 42 }), '');
    assert.equal(cardCode({}), '');
    assert.equal(cardCode(null), '');
});

test('validateCards keeps the code field and dedupes by question text only', () => {
    const cards = validateCards([
        {
            question: 'Was gibt der Code aus? (a)',
            code: 'print(1)',
            options: ['1', '2'],
            correct: [0],
        },
        {
            question: 'Was gibt der Code aus? (b)',
            code: 'print(2)',
            options: ['1', '2'],
            correct: [1],
        },
    ]);
    assert.equal(cards.length, 2);
    assert.equal(cards[1].code, 'print(2)');
});

test('code highlighting: known languages only, escaped output, a label', (t) => {
    const card = { code: 'if x < 3:\n    print("<b>")', codeLanguage: 'Python' };
    // Without highlight.js (offline before the vendor script) it stays plain.
    assert.equal(cardCodeLanguage(card), '');
    assert.equal(highlightedCode(card), null);

    globalThis.hljs = require('../vendor/highlight-11.12.0.min.js');
    t.after(() => delete globalThis.hljs);
    assert.equal(cardCodeLanguage(card), 'python');
    assert.equal(cardCodeLanguage({ code: 'x', codeLanguage: 'cs' }), 'cs');
    assert.equal(cardCodeLanguage({ code: 'x', codeLanguage: 'klingon' }), '');
    assert.equal(cardCodeLanguage({ code: 'x' }), '');

    const python = highlightedCode(card);
    assert.equal(python.label, 'Python');
    assert.match(python.html, /<span class="hljs-keyword">if<\/span>/);
    assert.ok(python.html.includes('&lt;b&gt;'), 'the source text is escaped');
    assert.ok(!python.html.includes('<b>'));
    assert.equal(highlightedCode({ code: 'int x = 1;', codeLanguage: 'csharp' }).label, 'C#');
});

/**
 * Local calendar date `offset` days from today, as YYYY-MM-DD.
 * @param {number} offset
 * @returns {string}
 */
function isoDayFromToday(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-');
}

test('daysUntil counts calendar days: today is 0, tomorrow 1, yesterday -1', () => {
    // The 24-hour-span version said "noch 1 Tag" on the exam day itself.
    assert.equal(daysUntil(isoDayFromToday(0)), 0);
    assert.equal(daysUntil(isoDayFromToday(1)), 1);
    assert.equal(daysUntil(isoDayFromToday(-1)), -1);
    assert.equal(daysUntil(isoDayFromToday(30)), 30);
});

test('exports: matching pairs and identify names are not lost', () => {
    const matching = {
        question: 'Ordne zu.',
        pairs: [
            { left: 'Deutschland', right: 'Berlin' },
            { left: null, right: 'Paris' },
        ],
        categories: ['Geo'],
        sourceDeck: 'deck',
    };
    assert.equal(
        pairsAsText(matching.pairs, '; '),
        'Deutschland → Berlin; (passt zu keinem) Paris'
    );
    // CSV: question, answer, explanation, options, correct options, categories, deck
    assert.deepEqual(csvRow(matching), [
        'Ordne zu.',
        'Deutschland → Berlin; (passt zu keinem) Paris',
        '',
        '',
        '',
        'Geo',
        'deck',
    ]);
    const identify = foldIdentitySet({
        set: { labelParts: ['first', 'last'] },
        cards: [{ type: 'identify', labels: { first: 'Ada', last: 'Lovelace' }, media: 'a.png' }],
    })[0];
    assert.equal(csvRow(identify)[1], 'Ada Lovelace');
    const mc = {
        question: 'Welche?',
        options: ['a', 'b'],
        correct: [1],
        explanations: { 0: 'nein' },
        explanation: 'Weil.',
    };
    assert.deepEqual(csvRow(mc).slice(1, 5), ['', 'a: nein; Weil.', 'a; b', 'b']);
});

test('deck texts are split at `inline` code and fenced blocks, nothing else', () => {
    const block = '```python\nif x:\n    print(x)\n```';
    assert.deepEqual(codeParts(block), [
        { kind: 'block', text: 'if x:\n    print(x)', language: 'python' },
    ]);
    assert.deepEqual(codeParts('```\na\n\nb\n```')[0].text, 'a\n\nb');
    assert.deepEqual(codeParts('Mit `push`, wie in JavaScript'), [
        { kind: 'text', text: 'Mit ' },
        { kind: 'code', text: 'push' },
        { kind: 'text', text: ', wie in JavaScript' },
    ]);
    assert.equal(textWithoutMarks(`Erst\n${block}\ndann`), 'Erst\nif x:\n    print(x)\ndann');
    // All of this is content of real decks, not Markdown.
    for (const text of [
        '200*100',
        '/* Tür */',
        '**kwargs',
        'a_b_c',
        '# Kommentar',
        'ein ` allein',
    ]) {
        assert.deepEqual(codeParts(text), [{ kind: 'text', text }]);
    }
    assert.deepEqual(codeParts(null), []);
});

test('exports show the code of an option without its marks', (t) => {
    const card = {
        question: 'Welche?',
        options: ['```\na = 1\nprint(a)\n```', 'Mit `push`'],
        correct: [0],
        explanations: { 1: '`push` gibt es nicht.' },
    };
    assert.deepEqual(csvRow(card).slice(2, 5), [
        'Mit push: push gibt es nicht.',
        'a = 1\nprint(a); Mit push',
        'a = 1\nprint(a)',
    ]);
    globalThis.sanitizeHTML = (x) => x;
    t.after(() => delete globalThis.sanitizeHTML);
    const [, back, extra] = ankiLine(card).split('\t');
    assert.equal(back, 'A) <pre>a = 1<br>print(a)</pre>');
    assert.equal(extra, 'B: <code>push</code> gibt es nicht.');
});

test('Anki export escapes text, since the file is declared as HTML', (t) => {
    globalThis.sanitizeHTML = (x) =>
        x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    t.after(() => delete globalThis.sanitizeHTML);
    const [front, back, extra, tags] = ankiLine({
        question: 'Ist 3 < 5?',
        answer: 'Ja, <b> bleibt Text',
        explanation: 'Zeile 1\nZeile 2',
        categories: ['Mathe Basics'],
        sourceDeck: 'deck',
    }).split('\t');
    assert.equal(front, 'Ist 3 &lt; 5?');
    assert.equal(back, 'Ja, &lt;b&gt; bleibt Text');
    assert.equal(extra, 'Zeile 1<br>Zeile 2');
    assert.equal(tags, 'Mathe_Basics deck::deck');
    const mcLine = ankiLine({ question: 'Q', options: ['x', 'y'], correct: [1] }).split('\t');
    assert.equal(mcLine[0], 'Q<br><br>A) x<br>B) y');
    assert.equal(mcLine[1], 'B) y');
});

test('validateCards: a malformed card is left out and does not cost the rest', () => {
    const data = {
        cards: [
            null,
            'text',
            { question: 'A?', answer: 'a' },
            { question: { de: 'B?' }, answer: 'b' },
            { question: 'C?', options: ['x', null], correct: [0] },
        ],
    };
    assert.deepEqual(
        validateCards(foldIdentitySet(data)).map((c) => c.question),
        ['A?']
    );
});

test('validateCards: numbers from a hand-written deck become text', () => {
    const [text, choice, matching] = validateCards([
        { question: 'Wie viele?', answer: 0, categories: [2024, ' ', 'Zahlen'] },
        { question: '2 + 2?', options: [3, 4], correct: [1, 1], categories: 'Rechnen' },
        {
            question: 'Ordne zu',
            pairs: [
                { left: 1, right: 2 },
                { left: null, right: 'x' },
            ],
        },
    ]);
    assert.deepEqual(text, {
        question: 'Wie viele?',
        answer: '0',
        categories: ['2024', 'Zahlen'],
    });
    assert.ok(textAnswersAccepted(text).has('0'));
    assert.deepEqual(choice.options, ['3', '4']);
    assert.deepEqual(choice.correct, [1]);
    assert.deepEqual(choice.categories, ['Rechnen']);
    assert.deepEqual(matching.pairs, [
        { left: '1', right: '2' },
        { left: null, right: 'x' },
    ]);
});

test('tidyDecks: decks stored by an older version load without breaking the list', () => {
    const cards = [{ question: 'Q', answer: 'A', categories: [7] }, null];
    assert.deepEqual(tidyDecks({ alt: { cards, meta: { name: 'Alt' } }, kaputt: { cards: 3 } }), {
        alt: { cards: [{ question: 'Q', answer: 'A', categories: ['7'] }], meta: { name: 'Alt' } },
    });
    assert.deepEqual(tidyDecks(null), {});
});

test('localDay: the day on the wall, also shortly after midnight', () => {
    assert.equal(localDay(new Date(2026, 0, 5, 0, 10)), '2026-01-05');
    assert.equal(localDay(new Date(2026, 11, 31, 23, 50)), '2026-12-31');
});

test('csvCell: quotes are doubled, formula-like text stays text', () => {
    assert.equal(csvCell('Er sagt "ja"; dann'), '"Er sagt ""ja""; dann"');
    assert.equal(csvCell('= weist zu'), '"\'= weist zu"');
    assert.equal(csvCell('-5'), '"-5"');
});
