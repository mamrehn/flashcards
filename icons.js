/**
 * Own small drawings, shared by all pages (globalThis.symbols):
 *   symbols.icon(name, size)      – line icon for a button or a line of text
 *   symbols.deckIcon(deck, size)  – the sign of a deck, in a simpler drawing
 *                                   up to 40 px so it stays legible when small
 *   symbols.typeIcon(type, size)  – multiple choice, free text, matching
 *   symbols.levelMark(level, px)  – round mark: how well something sits (0–3)
 *   symbols.solvedMark(px)        – right after a mistake: magnifier with a tick
 * All of them are decorative (aria-hidden): the text beside them carries the
 * meaning. The colours come from theme.css.
 */
(function () {
    'use strict';

    const SVG = 'http://www.w3.org/2000/svg';

    /** Line icons on a 24 px grid: one path each. */
    const LINES = {
        back: 'M15 5l-7 7 7 7',
        check: 'M5 12.5l5 5L19 7',
        cross: 'M6 6l12 12M18 6L6 18',
        wave: 'M4 14c2.5-5 5.5-5 8-2s5.5 3 8-2',
        dcheck: 'M2.5 13l4.5 4.5L15.5 8M12 16.5l1 1L21.5 8',
        loop: 'M5.5 13a6.7 6.7 0 1 0 1.8-5.6M5 3.8v4.4h4.4',
        theme: 'M12 3a9 9 0 1 0 0 18zm0 0a9 9 0 0 1 0 18',
        down: 'M6 9l6 6 6-6',
        up: 'M6 15l6-6 6 6',
        search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5',
        // Small lens, long handle: in a 24 px mark 'search' looks like a Q.
        lens: 'M9 2.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM13.5 13l8.5 8.5',
        unfold: 'M7 9.5l5-5 5 5M7 14.5l5 5 5-5',
        fold: 'M7 4.5l5 5 5-5M7 19.5l5-5 5 5',
        undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9',
        link: 'M8 12h8',
        info: 'M12 11v6M12 7v.2',
        bulb: 'M9 17.5c0-2-3-3.5-3-7.5a6 6 0 0 1 12 0c0 4-3 5.5-3 7.5zM9.5 21h5',
        bars: 'M4 20h16M7 20v-6M12 20V9M17 20V4',
        gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
        home: 'M4 11l8-7 8 7M6 10v10h12V10',
        eye: 'M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
        play: 'M8 5l11 7-11 7z',
        more: 'M5 12h.01M12 12h.01M19 12h.01',
        trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
        save: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14',
        book: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
        upload: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M5 20h14',
        fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
        sound: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
        soundOff: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
        people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14a6.5 6.5 0 0 1 3.5 6',
        note: 'M9 18V6l11-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
        lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
        unlock: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.800-1.200',
        swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
    };

    /** Card types on a 24 px grid. */
    const TYPES = {
        mc: 'M4 5h5v5H4zM13 7.5h7M4 14h5v5H4zM13 16.5h7',
        text: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM13 20h7',
        match: 'M2.5 12a3.2 3.2 0 1 0 6.400 0 3.2 3.2 0 1 0-6.400 0M9 12h6M15.100 12a3.2 3.2 0 1 0 6.400 0 3.2 3.2 0 1 0-6.400 0',
        other: 'M3 5h18v14H3zM9 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 18l6-5 4 3 3-2 4 4',
    };

    /** Deck signs on a 24 px grid, for sizes up to 40 px. */
    const DECKS_SMALL = {
        mehr: '<rect class="deck-fill" x="3" y="9" width="15" height="11" rx="1"/><path d="M7 5.5h14.5V16"/>',
        ip: '<path class="deck-fill" d="M12 1.5A7 7 0 0 1 19 8.5c0 5-7 11-7 11s-7-6-7-11a7 7 0 0 1 7-7z"/><circle class="deck-hole" cx="12" cy="8.5" r="2.700"/><path d="M3 22h18"/>',
        plan: '<path d="M12 8v4M4.5 17v-5h15v5"/><rect fill="currentColor" x="8.5" y="3" width="7" height="5" rx=".5"/><circle fill="currentColor" stroke="none" cx="4.5" cy="19" r="3.200"/><circle class="deck-fill" cx="19.5" cy="19" r="3.600"/>',
        switch: '<path d="M2 13h20v8H2z"/><path stroke-width="2.4" d="M7 17h.01M12 17h.01M17 17h.01"/><path class="deck-line" d="M4 6h15M15 2l4 4-4 4"/>',
        wlan: '<circle class="deck-fill" cx="12" cy="19" r="2.5"/><path class="deck-line" d="M7.5 13.5a6.5 6.5 0 0 1 9 0"/><path d="M3 8.5a13 13 0 0 1 18 0"/>',
        linux: '<path class="deck-line" d="M3 5l7 7-7 7"/><path d="M12 19h9"/>',
        cps: '<path d="M6.5 11.5A4 4 0 0 1 7 3.5a5.5 5.5 0 0 1 10.300 1.200 3.5 3.5 0 0 1 .2 6.800zM12 11.5v3"/><path class="deck-fill" d="M6 15h12v7.5H6z"/>',
        py: '<path stroke-width="3.200" class="deck-line" d="M4 20.5h11.5a4 4 0 0 0 0-8H9a4 4 0 0 1 0-8h6"/><path stroke-width="4.600" d="M16 4.5h3"/>',
        rest: '<path class="deck-line" d="M3 8h17M15.5 3.5L20 8l-4.5 4.5"/><path d="M21 17H4M8.5 12.5L4 17l4.5 4.5"/>',
        pib: '<path d="M2 6h13v12H2zM15 11l7-4v10l-7-4"/><circle class="deck-fill" cx="8.5" cy="12" r="2.800"/>',
        flag: '<path class="deck-fill" d="M5 4h15l-3.5 5 3.5 5H5z"/><path d="M5 21.5V3"/>',
    };

    /** The same signs on a 48 px grid with more detail. */
    const DECKS_LARGE = {
        ip: '<path class="deck-fill" d="M24 4a13 13 0 0 1 13 13c0 9-13 20-13 20S11 26 11 17A13 13 0 0 1 24 4z"/><circle class="deck-hole" cx="24" cy="17" r="5"/><path d="M4 43h40M13 35l-5 8M35 35l5 8"/>',
        plan: '<rect x="16" y="5" width="16" height="11" rx="1"/><path d="M24 16v9M8 33v-8h32v8M24 25v8"/><circle cx="8" cy="38" r="5"/><circle cx="24" cy="38" r="5"/><circle class="deck-fill" cx="40" cy="38" r="6"/>',
        switch: '<rect x="4" y="26" width="40" height="15" rx="1"/><path d="M10 31h4v5h-4zM18 31h4v5h-4zM26 31h4v5h-4zM34 31h4v5h-4z"/><path class="deck-line" d="M12 22V10h22M28 4l6 6-6 6"/>',
        wlan: '<circle class="deck-fill" cx="24" cy="38" r="4"/><path class="deck-line" d="M15 29a13 13 0 0 1 18 0"/><path d="M9 22a21.5 21.5 0 0 1 30 0M3 15a30 30 0 0 1 42 0"/>',
        linux: '<rect x="4" y="7" width="40" height="34" rx="2"/><path class="deck-line" d="M12 17l8 7-8 7"/><path d="M24 31h11"/>',
        cps: '<path d="M14 22a7.5 7.5 0 0 1 1-15 9.5 9.5 0 0 1 18 2 6.5 6.5 0 0 1 2 13z"/><path d="M24 22v8"/><path class="deck-fill" d="M12 30h24v14H12z"/><path d="M12 30h24v14H12zM6 34h6M6 40h6M36 34h6M36 40h6"/>',
        py: '<path stroke-width="5" class="deck-line" d="M8 41h23a7.5 7.5 0 0 0 0-15H18a7.5 7.5 0 0 1 0-15h14"/><path stroke-width="7" d="M33 11h4"/><path d="M42 11h3"/>',
        rest: '<rect x="4" y="9" width="11" height="30" rx="1"/><rect x="33" y="9" width="11" height="30" rx="1"/><path class="deck-line" d="M19 18h10M25 14l4 4-4 4"/><path d="M29 30H19M23 26l-4 4 4 4"/>',
        pib: '<rect x="4" y="12" width="26" height="22" rx="2"/><circle class="deck-line" cx="17" cy="23" r="6"/><path d="M30 19l12-6v20l-12-6"/>',
        flag: '<path d="M10 44V5"/><path class="deck-fill" d="M10 7h30l-7 10 7 10H10z"/><path d="M10 7h30l-7 10 7 10H10"/>',
        mehr: '<rect class="deck-fill" x="6" y="18" width="30" height="22" rx="2"/><path d="M14 11h29v21"/>',
    };

    // First match wins: "MAC_IP_Subnetting" is about addresses, a CPS deck
    // with Linux and Python chapters is about CPS.
    const DECK_WORDS = [
        [/flag/i, 'flag'],
        [/plusr|bild|video|bewegung|kamera|film/i, 'pib'],
        [/cps|cyber/i, 'cps'],
        [/subnet|ip-adress|ipv4|_ip_|mac-adress/i, 'ip'],
        [/wlan|wi-?fi|funk/i, 'wlan'],
        [/switch|vlan/i, 'switch'],
        [/netzwerkplan|nw_planung|topologie|netzwerk/i, 'plan'],
        [/rest|http|api/i, 'rest'],
        [/linux|bash|shell|terminal/i, 'linux'],
        [/python|programmier/i, 'py'],
    ];

    // "Fast" has one tick, "Sitzt" two: the sign alone tells the levels apart.
    const LEVEL_ICONS = ['loop', 'wave', 'check', 'dcheck'];

    /**
     * @param {string} body - trusted markup from the tables above
     * @param {number} size - px
     * @param {number} grid - side of the viewBox
     * @param {number} stroke - line width on that grid
     * @returns {SVGSVGElement}
     */
    function draw(body, size, grid, stroke) {
        const svg = document.createElementNS(SVG, 'svg');
        for (const [name, value] of Object.entries({
            class: 'icon',
            width: size,
            height: size,
            viewBox: `0 0 ${grid} ${grid}`,
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': stroke,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
            focusable: 'false',
        })) {
            svg.setAttribute(name, String(value));
        }
        svg.innerHTML = body;
        return svg;
    }

    /**
     * @param {string} name - a key of LINES
     * @param {number} [size]
     * @param {number} [stroke]
     * @returns {SVGSVGElement}
     */
    function icon(name, size = 22, stroke = 2.4) {
        return draw(`<path d="${LINES[name] || ''}"/>`, size, 24, stroke);
    }

    /**
     * Which sign a deck gets: from its title and file name.
     * @param {string} words - title, file name, learning unit … in one string
     * @returns {string} a key of DECKS_SMALL
     */
    function deckSign(words) {
        for (const [pattern, name] of DECK_WORDS) if (pattern.test(words)) return name;
        return 'mehr';
    }

    /**
     * @param {string} words - see deckSign
     * @param {number} [size]
     * @returns {SVGSVGElement}
     */
    function deckIcon(words, size = 24) {
        const name = deckSign(words);
        const svg =
            size > 40
                ? draw(DECKS_LARGE[name], size, 48, 2.2)
                : draw(DECKS_SMALL[name], size, 24, 2.4);
        svg.classList.add('deck-icon');
        return svg;
    }

    /**
     * @param {'mc'|'text'|'match'|'other'} type
     * @param {number} [size]
     * @returns {SVGSVGElement}
     */
    function typeIcon(type, size = 18) {
        return draw(`<path d="${TYPES[type] || TYPES.other}"/>`, size, 24, 2.3);
    }

    /**
     * @param {0|1|2|3} level
     * @param {number} [px] - diameter
     * @param {string} [sign] - another icon, e.g. 'lens' for a wrong answer
     * @returns {HTMLSpanElement}
     */
    function levelMark(level, px = 26, sign = LEVEL_ICONS[level]) {
        const mark = document.createElement('span');
        mark.className = 'level-mark';
        mark.dataset.level = String(level);
        mark.style.width = `${px}px`;
        mark.style.height = `${px}px`;
        mark.append(icon(sign, Math.round(px * 0.62), 3.2));
        return mark;
    }

    /**
     * The magnifier of a wrong answer with a tick in its lens: looked again,
     * found the mistake. The tick is a path of its own, so a page can draw it
     * last (cards.css: .solved-mark).
     * @param {number} [px] - diameter
     * @returns {HTMLSpanElement}
     */
    function solvedMark(px = 38) {
        const mark = levelMark(3, px);
        mark.classList.add('solved-mark');
        const lens = '<path d="M10.5 2a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM17 17l5 5"/>';
        const tick = '<path class="solved-tick" pathLength="1" d="M6.8 10.8l2.7 2.7 4.800-5.4"/>';
        mark.replaceChildren(draw(lens + tick, Math.round(px * 0.64), 24, 2.5));
        return mark;
    }

    globalThis.symbols = {
        icon,
        deckSign,
        deckIcon,
        typeIcon,
        levelMark,
        solvedMark,
        LEVEL_ICONS,
    };

    // Static markup asks for an icon with <i data-icon="check" data-size="20">.
    const fill = () => {
        for (const el of document.querySelectorAll('i[data-icon]')) {
            const { icon: name, size, stroke } = el.dataset;
            el.replaceWith(icon(name, Number(size) || 22, Number(stroke) || undefined));
        }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
    else fill();
})();
