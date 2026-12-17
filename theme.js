(function () {
    'use strict';

    var STORAGE_KEY = 'flashcards-theme';
    var DARK = 'dark';
    var LIGHT = 'light';

    /**
     *
     */
    function getPreferredTheme() {
        var stored = localStorage.getItem(STORAGE_KEY);
        if (stored === DARK || stored === LIGHT) {
            return stored;
        }
        if (
            globalThis.matchMedia &&
            globalThis.matchMedia('(prefers-color-scheme: dark)').matches
        ) {
            return DARK;
        }
        return LIGHT;
    }

    /**
     *
     * @param theme
     */
    function applyTheme(theme) {
        document.documentElement.dataset.theme = theme;
        updateToggleIcon(theme);
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            // The browser bar continues the page colour (each mode has its own).
            var page = getComputedStyle(document.documentElement).getPropertyValue('--mode-page');
            if (page) meta.setAttribute('content', page.trim());
        }
    }

    /**
     *
     * @param theme
     */
    function updateToggleIcon(theme) {
        var btn = document.querySelector('.theme-toggle');
        if (btn) {
            btn.setAttribute(
                'aria-label',
                theme === DARK ? 'Zum hellen Modus wechseln' : 'Zum dunklen Modus wechseln'
            );
        }
    }

    /**
     *
     */
    function toggleTheme() {
        var current = document.documentElement.dataset.theme || LIGHT;
        var next = current === DARK ? LIGHT : DARK;

        document.documentElement.classList.add('theme-transition');
        applyTheme(next);
        localStorage.setItem(STORAGE_KEY, next);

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
        // Half filled circle: the same sign in both themes, the label says more.
        btn.innerHTML =
            '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"></path></svg>';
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
        updateToggleIcon(document.documentElement.dataset.theme || LIGHT);
    }

    // Apply theme immediately to prevent flash
    applyTheme(getPreferredTheme());

    // Listen for system preference changes
    if (globalThis.matchMedia) {
        globalThis
            .matchMedia('(prefers-color-scheme: dark)')
            .addEventListener('change', function (e) {
                if (!localStorage.getItem(STORAGE_KEY)) {
                    applyTheme(e.matches ? DARK : LIGHT);
                }
            });
    }

    // Create button once DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', createToggleButton);
    } else {
        createToggleButton();
    }
})();
