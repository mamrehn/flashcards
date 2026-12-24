/** Everything that has to be green before a commit, except the end-to-end tests. */
import { runSteps } from './lib/steps.ts';

const npmRun = (script: string) =>
    ({ name: script, command: ['npm', 'run', '--silent', script] }) as const;

await runSteps(
    ['typecheck', 'lint', 'format:check', 'unused', 'architecture', 'test'].map((script) =>
        npmRun(script)
    )
);
