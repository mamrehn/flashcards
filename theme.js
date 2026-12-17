(function () {
    'use strict';

    var STORAGE_KEY = 'flashcards-theme';
    var BOARD_KEY = 'flashcards-theme-board';
    var storageKey = STORAGE_KEY;
    var DARK = 'dark';
    var LIGHT = 'light';
    var SYSTEM = 'system';
    var darkQuery = globalThis.matchMedia
        ? globalThis.matchMedia('(prefers-color-scheme: dark)')
        : null;

    /** The order in which the button goes through them, as in the style guide (§ 2.8). */
    var CHOICES = [SYSTEM, LIGHT, DARK];
    var WORDS = { system: 'automatisch', light: 'hell', dark: 'dunkel' };
    /* Half-filled circle, sun, moon: the sign shows the choice, not the colours. */
    var SIGNS = {
        system: 'M12 3a9 9 0 1 0 0 18zm0 0a9 9 0 0 1 0 18',
        light: 'M12 5.5v-3m0 19v-3m6.5-6.5h3m-19 0h3m11.1-4.6 2.1-2.1M5.3 18.7l2.1-2.1m0-9.2L5.3 5.3m13.4 13.4-2.1-2.1M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8',
        dark: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5',
    };

    /**
     * What the user chose. Nothing yet: like the system, the board light.
     * @returns {'system'|'light'|'dark'}
     */
    function getChoice() {
        var stored = localStorage.getItem(storageKey);
        if (CHOICES.includes(stored)) return stored;
        return storageKey === BOARD_KEY ? LIGHT : SYSTEM;
    }

    /**
     * Show the page in the colours of a choice.
     * @param {'system'|'light'|'dark'} choice
     */
    function applyTheme(choice) {
        var theme = choice;
        if (choice === SYSTEM) theme = darkQuery && darkQuery.matches ? DARK : LIGHT;
        document.documentElement.dataset.theme = theme;
        updateToggle(choice);
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            // The browser bar continues the page colour (each mode has its own).
            var page = getComputedStyle(document.documentElement).getPropertyValue('--mode-page');
            if (page) meta.setAttribute('content', page.trim());
        }
    }

    /**
     * @param {'system'|'light'|'dark'} choice
     */
    function updateToggle(choice) {
        var btn = document.querySelector('.theme-toggle');
        if (!btn) return;
        btn.querySelector('path').setAttribute('d', SIGNS[choice]);
        btn.title = 'Farbschema: ' + WORDS[choice];
        btn.setAttribute('aria-label', 'Farbschema wechseln, jetzt ' + WORDS[choice]);
    }

    /** One step further: automatisch, hell, dunkel. */
    function toggleTheme() {
        var next = CHOICES[(CHOICES.indexOf(getChoice()) + 1) % CHOICES.length];

        document.documentElement.classList.add('theme-transition');
        applyTheme(next);
        localStorage.setItem(storageKey, next);

        setTimeout(function () {
            document.documentElement.classList.remove('theme-transition');
        }, 350);
    }

    /**
     *
     */
    function createToggleButton() {
        var btn = document.createElement('button');
        btn.className = 'theme-toggle';
        btn.type = 'button';
        btn.innerHTML =
            '<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path></path></svg>';
        btn.addEventListener('click', toggleTheme);
        // Pages with a header offer a slot so the toggle sits inside it instead
        // of floating over the header text (which it covered on phones).
        var slot = document.querySelector('[data-theme-toggle-slot]');
        if (slot) {
            btn.classList.add('theme-toggle--inline');
            slot.append(btn);
        } else {
            document.body.append(btn);
        }
        updateToggle(getChoice());
    }

    /**
     * The quiz on the classroom board: light unless the teacher chose dark for
     * the board itself. Their choice for the other pages stays as it is (a lit
     * room washes out dark slides).
     */
    globalThis.useBoardTheme = function () {
        storageKey = BOARD_KEY;
        applyTheme(getChoice());
    };

    // Apply theme immediately to prevent flash
    applyTheme(getChoice());

    // Follow the system live while nothing else is chosen
    if (darkQuery) {
        darkQuery.addEventListener('change', function () {
            if (getChoice() === SYSTEM) applyTheme(SYSTEM);
        });
    }

    // Create button once DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', createToggleButton);
    } else {
        createToggleButton();
    }
})();
