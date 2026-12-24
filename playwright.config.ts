/**
 * End-to-end tests (tests/e2e/*.spec.ts): real browsers against the built site
 * and a local relay. `npm run test:e2e` runs them in Chromium; the first time on
 * a computer `npx playwright install chromium` fetches the browser. GitHub runs
 * them in the engines of Firefox and Safari (iPhones) as well.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const isCI = Boolean(process.env['CI']);

export default defineConfig({
    testDir: 'tests/e2e',
    // A round of the quiz has pauses for its sounds and a restart of the relay.
    timeout: 120_000,
    expect: { timeout: 15_000 },
    // Every test starts a relay of its own, so they can run side by side.
    fullyParallel: true,
    ...(isCI ? { workers: 2 } : {}),
    retries: isCI ? 2 : 0,
    forbidOnly: isCI,
    reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: `http://127.0.0.1:${PORT}`,
        trace: 'retain-on-failure',
    },
    projects: [
        { name: 'chromium', use: devices['Desktop Chrome'] },
        { name: 'firefox', use: devices['Desktop Firefox'] },
        { name: 'webkit', use: devices['Desktop Safari'] },
    ],
    webServer: {
        command: `node scripts/serve-dist.ts ${PORT}`,
        url: `http://127.0.0.1:${PORT}/index.html`,
        reuseExistingServer: !isCI,
    },
});
