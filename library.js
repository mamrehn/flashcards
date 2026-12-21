/**
 * Lernkarten-Bibliothek (Library) page.
 *
 * Renders a grid of decks from decks/library.json and a per-deck detail view
 * (?deck=<id>). Importing (and updating) always goes through cards.html
 * (?import=<id>), which validates the cards, keeps the deck's meta and writes
 * per-deck library metadata; this page only reads that metadata to show the
 * "imported" and "update available" badges.
 */

const MANIFEST_URL = 'decks/library.json';
const SAVED_DECKS_KEY = 'flashcardDecks';
const LIBRARY_META_KEY = 'flashcardLibraryMeta';

let manifest = null;

const els = {
    loading: null,
    error: null,
    grid: null,
    gridContainer: null,
    detail: null,
    detailContent: null,
    backLink: null,
    search: null,
    empty: null,
    gradeChips: null,
    facetsLabel: null,
    resultCount: null,
    facetsPanel: null,
    facets: null,
    facetsClear: null,
    facetsToggle: null,
};

/**
 * Faceted-filter axes (in display order). Each axis reads a single
 * meta field; values are enumerated from the loaded manifest. Axes
 * with fewer than 2 distinct values are hidden — single-option groups
 * are pure noise (no narrowing power).
 */
const FACET_DEFS = [
    { key: 'institution', label: 'Schulart' },
    { key: 'program', label: 'Bildungsgang' },
    { key: 'subject', label: 'Fach' },
    { key: 'learningUnit', label: 'Lerneinheit' },
    // Categories live at the deck level (deck.categories[].name), not
    // inside meta. Default-collapsed because the value list is long
    // (often one entry per deck-section) and would otherwise dominate
    // the sidebar.
    { key: 'categories', label: 'Themen', defaultOpen: false },
];

/**
 * Pull all values for a facet axis off a deck. Returns an array
 * regardless of source shape so callers don't have to branch:
 *   - meta single-string field → [value] when non-empty
 *   - deck.categories          → list of category names
 *   - meta array field         → its contents (string-filtered)
 * @param deck
 * @param key
 */
function getDeckValues(deck, key) {
    if (key === 'categories') {
        if (!Array.isArray(deck.categories)) return [];
        return deck.categories
            .map((c) => (c && typeof c.name === 'string' ? c.name : null))
            .filter((n) => n !== null && n !== '');
    }
    const v = deck.meta && deck.meta[key];
    if (typeof v === 'string') return v === '' ? [] : [v];
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' && x !== '');
    return [];
}

/**
 * Active filter state. `text` is the free-text search; `facets`
 * holds selected values per axis (key → Set<string>). Axes with no
 * selections are absent from the map entirely.
 */
const filterState = {
    text: '',
    facets: new Map(),
};

/** Filter groups the user has opened or closed: axis key → open. */
const facetsOpen = new Map();

const PAGE_TITLE = document.title;

document.addEventListener('DOMContentLoaded', init);

/**
 *
 */
async function init() {
    cacheElements();
    bindEvents();
    // A way back to the study app once there is something to study.
    if (els.myDecksLink) els.myDecksLink.hidden = readSavedDeckIndex().names.size === 0;
    await loadManifest();
    routeFromURL();
}

/**
 *
 */
function cacheElements() {
    els.loading = document.querySelector('#loading-state');
    els.error = document.querySelector('#error-state');
    els.gridContainer = document.querySelector('#grid-view');
    els.grid = document.querySelector('#deck-grid');
    els.detail = document.querySelector('#detail-view');
    els.detailContent = document.querySelector('#detail-content');
    els.backLink = document.querySelector('.back-link');
    els.search = document.querySelector('#library-search');
    els.empty = document.querySelector('#empty-state');
    els.gradeChips = document.querySelector('#grade-chips');
    els.facetsLabel = document.querySelector('#facets-toggle-label');
    els.resultCount = document.querySelector('#result-count');
    els.facetsPanel = document.querySelector('#facets-panel');
    els.facets = document.querySelector('#facets');
    els.facetsClear = document.querySelector('#facets-clear');
    els.facetsToggle = document.querySelector('#facets-toggle');
    els.myDecksLink = document.querySelector('#my-decks-link');
}

/**
 *
 */
function bindEvents() {
    // Back-arrow: from the detail view, transition in-page to the grid
    // (no reload); from the grid, fall through to the default index.html
    // link target.
    els.backLink.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        history.pushState({}, '', 'library.html');
        routeFromURL();
    });
    els.search.addEventListener('input', () => {
        filterState.text = els.search.value.trim().toLowerCase();
        applyFiltersToUI();
    });
    els.facetsClear.addEventListener('click', () => {
        filterState.facets.clear();
        applyFiltersToUI();
    });
    els.facetsToggle.addEventListener('click', () => {
        els.facetsPanel.hidden = !els.facetsPanel.hidden;
        els.facetsToggle.setAttribute('aria-expanded', String(!els.facetsPanel.hidden));
    });
    globalThis.addEventListener('popstate', routeFromURL);
}

/**
 *
 */
async function loadManifest() {
    try {
        // Cache-busting via timestamp ensures returning visitors notice the
        // moment a new manifest is published; SW still serves cache-first
        // for the underlying request, so this just hints freshness.
        const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        manifest = sanitizeParsedJSON(await res.json());
        if (!manifest || !Array.isArray(manifest.decks)) {
            throw new Error('Manifest hat ein unerwartetes Format.');
        }
        els.loading.classList.add('hidden');
    } catch (error) {
        console.error('Failed to load library manifest:', error);
        els.loading.classList.add('hidden');
        els.error.textContent =
            'Bibliothek konnte nicht geladen werden. Bitte später erneut versuchen.';
        els.error.classList.remove('hidden');
    }
}

/**
 *
 */
function routeFromURL() {
    if (!manifest) return;
    const params = new URLSearchParams(location.search);
    const deckId = params.get('deck');
    if (deckId) {
        showDetail(deckId);
    } else {
        showGrid();
    }
}

/**
 *
 */
function showGrid() {
    document.title = PAGE_TITLE;
    els.detail.classList.add('hidden');
    els.gridContainer.classList.remove('hidden');
    applyFiltersToUI();
}

/**
 * Re-render facets, grid, result counter, and reset-button visibility
 * after any filter-state change.
 */
function applyFiltersToUI() {
    renderGradeChips();
    renderFacets();
    renderGrid();
    renderResultCount();
    renderClearButton();
}

/**
 * True when the deck matches the free-text needle in any of its
 * indexed fields. Empty needle matches everything.
 * @param deck
 * @param needle
 */
function matchesText(deck, needle) {
    if (!needle) return true;
    if (deck.title.toLowerCase().includes(needle)) return true;
    if (deck.categories.some((c) => c.name.toLowerCase().includes(needle))) return true;
    const m = deck.meta || {};
    const haystack = [
        m.institution,
        m.program,
        m.subject,
        m.gradeLevel,
        m.learningUnit,
        m.description,
        m.author,
    ];
    return haystack.some((v) => typeof v === 'string' && v.toLowerCase().includes(needle));
}

/**
 * True when the deck satisfies the active facet selections, optionally
 * skipping one axis (used when computing per-value counts so a facet's
 * own selections don't zero out its other values).
 * @param deck
 * @param skipKey
 */
function matchesFacets(deck, skipKey) {
    for (const [key, selected] of filterState.facets) {
        if (key === skipKey) continue;
        // OR within axis: at least one of the deck's values must be
        // in the selected set. Works uniformly for single-string axes
        // (one value) and array axes (tags).
        const deckValues = getDeckValues(deck, key);
        if (!deckValues.some((v) => selected.has(v))) return false;
    }
    return true;
}

/**
 * Decks visible under the current full filter state.
 */
function visibleDecks() {
    return manifest.decks.filter((d) => matchesText(d, filterState.text) && matchesFacets(d, null));
}

/**
 * Map<value, count> for one axis, intersection-aware: counts reflect
 * how many decks would remain if the user were to additionally pick
 * each value, given everything *else* that's currently filtering.
 * Uses the same skip-self trick that Amazon-style facet UIs use so
 * the user can see what's reachable from here.
 * @param facetKey
 */
function countsFor(facetKey) {
    const counts = new Map();
    for (const d of manifest.decks) {
        if (!matchesText(d, filterState.text)) continue;
        if (!matchesFacets(d, facetKey)) continue;
        for (const v of getDeckValues(d, facetKey)) {
            counts.set(v, (counts.get(v) || 0) + 1);
        }
    }
    return counts;
}

/**
 * Sort facet values: gradeLevel numerically when possible (so 8 < 10
 * < 11), learningUnit by its leading "LSn.m" tokens, otherwise locale.
 * @param key
 * @param values
 */
function sortFacetValues(key, values) {
    if (key === 'gradeLevel') {
        return [...values].toSorted((a, b) => {
            const an = Number.parseInt(a, 10);
            const bn = Number.parseInt(b, 10);
            if (Number.isNaN(an) || Number.isNaN(bn)) return a.localeCompare(b, 'de');
            return an - bn || a.localeCompare(b, 'de');
        });
    }
    return [...values].toSorted((a, b) => a.localeCompare(b, 'de'));
}

/**
 *
 */
function renderFacets() {
    // Every tap draws the panel anew: the keyboard stays on the same box.
    const focused = els.facets.contains(document.activeElement)
        ? document.activeElement.dataset.facet
        : undefined;
    els.facets.innerHTML = '';
    let anyAxis = false;
    for (const def of FACET_DEFS) {
        const counts = countsFor(def.key);
        const selected = filterState.facets.get(def.key);
        // Hide only fully-empty axes. A single-value axis still has
        // narrowing power when some decks have the value and others
        // don't (e.g. ticking "Berufsschule" filters out a demo deck
        // that has no institution at all). An axis with selections is
        // always shown so the user can unselect it.
        if (counts.size === 0 && (!selected || selected.size === 0)) continue;
        anyAxis = true;
        els.facets.append(buildFacetGroup(def, counts, selected));
    }
    if (!anyAxis) {
        const empty = document.createElement('p');
        empty.className = 'facets-empty';
        empty.textContent = 'Keine Filter verfügbar.';
        els.facets.append(empty);
    }
    if (focused) els.facets.querySelector(`[data-facet="${CSS.escape(focused)}"]`)?.focus();
}

/**
 *
 * @param def
 * @param counts
 * @param selected
 */
function buildFacetGroup(def, counts, selected) {
    const group = document.createElement('details');
    group.className = 'facet-group';
    // As the user left it. Before that: open unless opted out, and an axis
    // with a selection is open so it can be seen (and unselected).
    group.open =
        facetsOpen.get(def.key) ??
        (def.defaultOpen !== false || Boolean(selected && selected.size > 0));

    const summary = document.createElement('summary');
    summary.className = 'facet-summary';
    summary.textContent = def.label;
    // The click comes before the change of state.
    summary.addEventListener('click', () => facetsOpen.set(def.key, !group.open));
    group.append(summary);

    const list = document.createElement('div');
    list.className = 'facet-options';

    // Union of reachable values + already-selected values (so a
    // selection that has been narrowed out of reach by other facets
    // still shows up — otherwise the user can't unselect it).
    const allValues = new Set(counts.keys());
    if (selected) for (const v of selected) allValues.add(v);

    for (const value of sortFacetValues(def.key, allValues)) {
        list.append(buildFacetOption(def.key, value, counts.get(value) || 0, selected));
    }
    group.append(list);
    return group;
}

/**
 *
 * @param key
 * @param value
 * @param count
 * @param selected
 */
function buildFacetOption(key, value, count, selected) {
    const opt = document.createElement('label');
    opt.className = 'facet-option';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(selected && selected.has(value));
    cb.dataset.facet = `${key}: ${value}`;
    cb.addEventListener('change', () => toggleFacet(key, value, cb.checked));
    opt.append(cb);

    const labelEl = document.createElement('span');
    labelEl.className = 'facet-option-label';
    labelEl.textContent = value;
    opt.append(labelEl);

    const countEl = document.createElement('span');
    countEl.className = 'facet-option-count';
    countEl.textContent = String(count);
    opt.append(countEl);

    return opt;
}

/**
 *
 * @param key
 * @param value
 * @param checked
 */
function toggleFacet(key, value, checked) {
    let set = filterState.facets.get(key);
    if (checked) {
        if (!set) {
            set = new Set();
            filterState.facets.set(key, set);
        }
        set.add(value);
    } else if (set) {
        set.delete(value);
        if (set.size === 0) filterState.facets.delete(key);
    }
    applyFiltersToUI();
}

/**
 *
 */
function renderGrid() {
    els.grid.innerHTML = '';
    const filtered = visibleDecks();
    const libMeta = readLibraryMeta();
    const saved = readSavedDeckIndex();

    if (filtered.length === 0) {
        renderEmptyState();
        return;
    }
    els.empty.classList.add('hidden');

    for (const deck of filtered) {
        els.grid.append(buildDeckCard(deck, importStatus(deck, libMeta, saved)));
    }
}

/**
 *
 */
function renderEmptyState() {
    els.empty.innerHTML = '';
    if (filterState.text || filterState.facets.size > 0) {
        els.empty.append(document.createTextNode('Keine Decks passen zu den aktiven Filtern. '));
        const reset = document.createElement('a');
        reset.href = '#';
        reset.textContent = 'Filter zurücksetzen';
        reset.addEventListener('click', (e) => {
            e.preventDefault();
            resetAllFilters();
        });
        els.empty.append(reset);
    } else {
        els.empty.textContent = 'Keine Decks in der Bibliothek gefunden.';
    }
    els.empty.classList.remove('hidden');
}

/**
 *
 */
function renderResultCount() {
    const total = manifest.decks.length;
    const active = filterState.text || filterState.facets.size > 0;
    if (!active || total === 0) {
        els.resultCount.hidden = true;
        return;
    }
    const visible = visibleDecks().length;
    els.resultCount.hidden = false;
    els.resultCount.textContent = `${visible} von ${total} Decks`;
}

/**
 *
 */
function renderClearButton() {
    const activeFacetCount = [...filterState.facets.values()].reduce((n, s) => n + s.size, 0);
    els.facetsClear.hidden = activeFacetCount === 0;
    // The class chips show their own state, so only the folded filters count.
    const folded = activeFacetCount - (filterState.facets.get('gradeLevel')?.size || 0);
    els.facetsLabel.textContent = folded > 0 ? `Filter (${folded})` : 'Filter';
}

/**
 *
 */
function resetAllFilters() {
    filterState.text = '';
    filterState.facets.clear();
    els.search.value = '';
    applyFiltersToUI();
}

/**
 * The words that tell which sign a deck gets (icons.js).
 * @param {object} deck - manifest entry
 * @returns {string}
 */
function deckWords(deck) {
    return `${deck.title} ${deck.filename} ${deck.meta?.learningUnit || ''}`;
}

/**
 * Where a deck belongs, in one line: "ITT, Klasse 11".
 * @param {object|null} meta
 * @returns {string}
 */
function deckPlace(meta) {
    if (!meta) return '';
    return [meta.subject, meta.gradeLevel ? `Klasse ${meta.gradeLevel}` : '']
        .filter(Boolean)
        .join(', ');
}

/**
 * Build a deck card: the whole card opens the deck's page, its button starts
 * learning right away.
 * @param {object} deck - manifest entry
 * @param {{current: boolean}|null} status - see importStatus
 * @returns {HTMLElement}
 */
function buildDeckCard(deck, status) {
    const card = document.createElement('article');
    card.className = 'deck-card';

    const head = document.createElement('div');
    head.className = 'deck-card-head';
    head.append(globalThis.symbols.deckIcon(deckWords(deck), 48));
    const names = document.createElement('div');
    const title = document.createElement('h2');
    title.className = 'deck-card-title';
    const link = document.createElement('a');
    link.className = 'deck-card-link';
    link.href = `library.html?deck=${encodeURIComponent(deck.id)}`;
    link.textContent = deck.title;
    link.addEventListener('click', (e) => {
        // Let modified clicks (new tab/window) behave like normal links.
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        history.pushState({}, '', link.href);
        routeFromURL();
        globalThis.scrollTo(0, 0);
    });
    title.append(link);
    names.append(title);
    const place = deckPlace(deck.meta);
    if (place) {
        const placeEl = document.createElement('p');
        placeEl.className = 'deck-card-place';
        placeEl.textContent = place;
        names.append(placeEl);
    }
    head.append(names);
    card.append(head);

    if (deck.meta && deck.meta.description) {
        const desc = document.createElement('p');
        desc.className = 'deck-card-description';
        desc.textContent = deck.meta.description;
        card.append(desc);
    }

    const foot = document.createElement('div');
    foot.className = 'deck-card-foot';
    const count = document.createElement('p');
    count.className = 'deck-card-count';
    const number = document.createElement('strong');
    number.textContent = String(deck.questionCount);
    count.append(number, ' Karten');
    foot.append(count);
    if (status) {
        const pill = document.createElement('span');
        pill.className = status.current ? 'status-pill imported' : 'status-pill update';
        pill.append(
            globalThis.symbols.icon(status.current ? 'check' : 'loop', 16, 3),
            status.current ? 'geladen' : 'neue Fassung'
        );
        foot.append(pill);
    }
    const go = document.createElement('a');
    go.className = 'deck-card-go push-quiet';
    go.href = `cards.html?import=${encodeURIComponent(deck.id)}`;
    go.textContent = status ? 'Weiterlernen' : 'Lernen';
    go.setAttribute('aria-label', `${go.textContent}: ${deck.title}`);
    foot.append(go);
    card.append(foot);

    return card;
}

/**
 * One chip per class level that occurs; tapping the active one shows all again.
 */
function renderGradeChips() {
    const grades = sortFacetValues(
        'gradeLevel',
        new Set(manifest.decks.flatMap((d) => getDeckValues(d, 'gradeLevel')))
    );
    const selected = filterState.facets.get('gradeLevel');
    els.gradeChips.innerHTML = '';
    els.gradeChips.hidden = grades.length < 2;
    for (const grade of [null, ...grades]) {
        const active = grade === null ? !selected : Boolean(selected?.has(grade));
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.setAttribute('aria-pressed', String(active));
        if (active) chip.append(globalThis.symbols.icon('check', 16, 3));
        chip.append(grade === null ? 'Alle' : `Klasse ${grade}`);
        chip.addEventListener('click', () => {
            if (grade === null || active) filterState.facets.delete('gradeLevel');
            else filterState.facets.set('gradeLevel', new Set([grade]));
            applyFiltersToUI();
            els.gradeChips.querySelector('[aria-pressed="true"]')?.focus();
        });
        els.gradeChips.append(chip);
    }
}

/**
 * Labeled metadata section for the detail page. Shows every meta field
 * that exists plus the zip filename, version hash, and byte size so the
 * user can match the displayed title (meta.name) back to the source file.
 * @param deck
 */
function buildMetaTable(deck) {
    const m = deck.meta || {};
    const fileLink = document.createElement('a');
    fileLink.href = `https://github.com/mamrehn/flashcards/blob/main/decks/${encodeURIComponent(deck.filename)}`;
    fileLink.target = '_blank';
    fileLink.rel = 'noopener noreferrer';
    fileLink.textContent = deck.filename;

    const rows = [
        ['Schulart', m.institution],
        ['Bildungsgang', m.program],
        ['Fach', m.subject],
        ['Klasse', m.gradeLevel],
        ['Lerneinheit', m.learningUnit],
        ['Autor:in', m.author],
        ['Datei', fileLink],
        ['Version', deck.version],
        ['Größe', formatBytes(deck.size)],
    ].filter(([, value]) => {
        if (value instanceof Node) return true;
        return typeof value === 'string' && value !== '';
    });

    const dl = document.createElement('dl');
    dl.className = 'detail-meta';
    for (const [label, value] of rows) {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        if (value instanceof Node) dd.append(value);
        else dd.textContent = value;
        row.append(dt);
        row.append(dd);
        dl.append(row);
    }
    return dl;
}

/** Card types in their fixed order: manifest key, icon, colour token, name. */
const CARD_TYPES = [
    { key: 'multipleChoice', icon: 'mc', name: 'Multiple Choice' },
    { key: 'text', icon: 'text', name: 'Freitext' },
    { key: 'matching', icon: 'match', name: 'Zuordnen' },
    { key: 'identify', icon: 'other', name: 'Bilder' },
];

/**
 * The card types of a deck with their counts; also the key to the bars below.
 * @param {object} types - counts by manifest key
 * @returns {HTMLUListElement}
 */
function buildTypeLegend(types) {
    const list = document.createElement('ul');
    list.className = 'type-legend';
    for (const { key, icon, name } of CARD_TYPES) {
        if (!types[key]) continue;
        const li = document.createElement('li');
        const mark = document.createElement('span');
        mark.className = 'type-mark';
        mark.dataset.type = icon;
        mark.append(globalThis.symbols.typeIcon(icon, 17));
        const count = document.createElement('strong');
        count.textContent = String(types[key]);
        li.append(mark, count, ` ${name}`);
        list.append(li);
    }
    return list;
}

/**
 * The deck's topics, each as a bar split by card type. All bars share one
 * scale, so their lengths can be compared.
 * @param {Array<{name: string, count: number, types?: object}>} categories
 * @returns {HTMLUListElement}
 */
function buildTopicBars(categories) {
    const longest = Math.max(...categories.map((c) => c.count));
    const list = document.createElement('ul');
    list.className = 'topic-bars';
    for (const cat of categories) {
        const li = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'topic-name';
        name.textContent = cat.name;
        const bar = document.createElement('span');
        bar.className = 'topic-bar';
        const parts = [];
        for (const { key, icon, name: typeName } of CARD_TYPES) {
            const n = cat.types?.[key];
            if (!n) continue;
            const part = document.createElement('i');
            part.dataset.type = icon;
            part.style.width = `${(n / longest) * 100}%`;
            part.title = `${n} ${typeName}`;
            part.textContent = String(n);
            bar.append(part);
            parts.push(`${n} ${typeName}`);
        }
        if (parts.length === 0) {
            // A library.json from before the split has only the totals.
            const part = document.createElement('i');
            part.dataset.type = 'other';
            part.style.width = `${(cat.count / longest) * 100}%`;
            bar.append(part);
            parts.push(`${cat.count} Karten`);
        }
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', parts.join(', '));
        const total = document.createElement('strong');
        total.className = 'topic-total';
        total.textContent = String(cat.count);
        li.append(name, bar, total);
        list.append(li);
    }
    return list;
}

/**
 *
 * @param deckId
 */
function showDetail(deckId) {
    const deck = manifest.decks.find((d) => d.id === deckId);
    if (!deck) {
        els.gridContainer.classList.add('hidden');
        els.detail.classList.remove('hidden');
        els.detailContent.innerHTML = '';
        const msg = document.createElement('div');
        msg.className = 'state-message';
        msg.textContent =
            'Dieses Deck wurde nicht in der Bibliothek gefunden. Vielleicht wurde es entfernt.';
        els.detailContent.append(msg);
        return;
    }

    els.gridContainer.classList.add('hidden');
    els.detail.classList.remove('hidden');
    document.title = `${deck.title} – ${PAGE_TITLE}`;

    renderDetail(deck, importStatus(deck, readLibraryMeta(), readSavedDeckIndex()));
}

/**
 *
 * @param deck
 * @param {{current: boolean}|null} status - see importStatus
 */
function renderDetail(deck, status) {
    els.detailContent.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'detail-head';
    head.append(globalThis.symbols.deckIcon(deckWords(deck), 120));
    const intro = document.createElement('div');
    intro.className = 'detail-intro';
    head.append(intro);

    const title = document.createElement('h1');
    title.className = 'detail-title';
    title.textContent = deck.title;
    intro.append(title);

    if (deck.meta && deck.meta.description) {
        const desc = document.createElement('p');
        desc.className = 'detail-description';
        desc.textContent = deck.meta.description;
        intro.append(desc);
    }

    const actions = document.createElement('div');
    actions.className = 'detail-actions';
    const importBtn = document.createElement('a');
    importBtn.href = `cards.html?import=${encodeURIComponent(deck.id)}`;
    importBtn.className = 'push';
    if (status) {
        importBtn.textContent = status.current ? 'Weiterlernen' : 'Neue Fassung holen';
    } else {
        importBtn.textContent = 'Jetzt lernen';
    }
    const previewBtn = document.createElement('a');
    previewBtn.className = 'push-quiet';
    previewBtn.href = `cards.html?preview=${encodeURIComponent(deck.id)}`;
    previewBtn.textContent = 'Karten ansehen';
    previewBtn.title = 'Alle Karten dieses Decks nacheinander lesen, ohne zu speichern';
    actions.append(importBtn, previewBtn);
    intro.append(actions);

    if (status) {
        const note = document.createElement('p');
        note.className = 'detail-status';
        note.append(
            globalThis.symbols.icon(status.current ? 'check' : 'loop', 18, 3),
            status.current
                ? 'Du hast dieses Deck schon geladen.'
                : 'Dieses Deck hat sich geändert. Dein Lernstand bleibt, nur umformulierte Fragen starten neu.'
        );
        intro.append(note);
    }
    els.detailContent.append(head);

    const topics = document.createElement('section');
    topics.className = 'detail-section';
    const topicsHead = document.createElement('div');
    topicsHead.className = 'detail-section-head';
    const heading = document.createElement('h2');
    const cards = deck.questionCount === 1 ? '1 Karte' : `${deck.questionCount} Karten`;
    const themes = deck.categories.length;
    heading.textContent = themes > 1 ? `${cards} in ${themes} Themen` : cards;
    topicsHead.append(heading, buildTypeLegend(deck.types));
    topics.append(topicsHead);
    if (deck.categories.length > 0) topics.append(buildTopicBars(deck.categories));
    els.detailContent.append(topics);

    const longSection = buildLongDescription(deck.longDescription);
    if (longSection) els.detailContent.append(longSection);

    const facts = document.createElement('section');
    facts.className = 'detail-section';
    const factsHead = document.createElement('h2');
    factsHead.textContent = 'Über das Deck';
    facts.append(factsHead, buildMetaTable(deck));
    els.detailContent.append(facts);
}

/**
 * Render the deck's long-form Markdown description as a sanitized HTML
 * fragment. Returns null when nothing to render or when marked/DOMPurify
 * aren't loaded (CDN blocked, offline first load before SW caches).
 *
 * Threat model: longDescription comes from library.json which is built from
 * deck-author content. Treat it as semi-trusted: parse Markdown with raw HTML
 * disabled, then post-process with DOMPurify as defense-in-depth.
 * @param {string | undefined} md
 * @returns {HTMLElement | null}
 */
function buildLongDescription(md) {
    if (typeof md !== 'string' || md.trim() === '') return null;
    if (globalThis.marked === undefined || globalThis.DOMPurify === undefined) {
        return null;
    }
    const wrap = document.createElement('section');
    wrap.className = 'detail-section';
    const heading = document.createElement('h2');
    heading.textContent = 'Themenüberblick';
    wrap.append(heading);

    const body = document.createElement('div');
    body.className = 'detail-long-description-body';
    const rawHtml = globalThis.marked.parse(md, { gfm: true, breaks: false, async: false });
    // DOMPurify with default profile blocks <script>, javascript: URIs, event
    // handlers, and other XSS vectors. Restrict to a markdown-typical tag set
    // so even an unexpected parser output can't reach more exotic elements.
    body.innerHTML = globalThis.DOMPurify.sanitize(rawHtml, {
        ALLOWED_TAGS: [
            'a',
            'b',
            'blockquote',
            'br',
            'code',
            'em',
            'h1',
            'h2',
            'h3',
            'h4',
            'h5',
            'h6',
            'hr',
            'i',
            'li',
            'ol',
            'p',
            'pre',
            'strong',
            'ul',
        ],
        ALLOWED_ATTR: ['href', 'title'],
        ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#|\/)/i,
    });
    // External links (e.g. chapters of the course book in Mebis) open in a
    // new tab, so the deck page stays where the student left it.
    for (const link of body.querySelectorAll('a[href^="http"]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    }
    wrap.append(body);
    return wrap;
}

/**
 *
 * @param n
 */
function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/**
 *
 */
function readLibraryMeta() {
    try {
        const raw = localStorage.getItem(LIBRARY_META_KEY);
        if (!raw) return {};
        const parsed = sanitizeParsedJSON(JSON.parse(raw));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

/**
 * Names and topic titles of the decks saved on this device (cards.js storage).
 * @returns {{names: Set<string>, titles: Set<string>}}
 */
function readSavedDeckIndex() {
    const names = new Set();
    const titles = new Set();
    try {
        const saved = sanitizeParsedJSON(JSON.parse(localStorage.getItem(SAVED_DECKS_KEY) || '{}'));
        for (const [name, deck] of Object.entries(saved || {})) {
            names.add(name);
            if (deck && deck.meta && typeof deck.meta.name === 'string') titles.add(deck.meta.name);
        }
    } catch {
        // Unreadable storage: treat as nothing imported.
    }
    return { names, titles };
}

/**
 * Import status of a library deck on this device, or null when not imported.
 * Metadata entries are keyed by saved deck name (cards.js); entries from the
 * library's former in-page update were keyed by the deck title. Match on
 * libraryId and only count entries whose deck still exists, so a deck deleted
 * in the study app no longer shows as "imported".
 * @param {{id: string, title: string, version: string}} deck
 * @param {object} libMeta - readLibraryMeta()
 * @param {{names: Set<string>, titles: Set<string>}} saved - readSavedDeckIndex()
 * @returns {{current: boolean}|null}
 */
function importStatus(deck, libMeta, saved) {
    let status = null;
    for (const [key, m] of Object.entries(libMeta)) {
        if (!m || m.libraryId !== deck.id) continue;
        const exists = saved.names.has(key) || (key === deck.title && saved.titles.has(key));
        if (!exists) continue;
        const current = m.libraryVersion === deck.version;
        // Any outdated part of a multi-file deck makes the whole deck outdated.
        if (!status || !current) status = { current };
    }
    return status;
}
