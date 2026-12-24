/** Type-checks every part of the repository with the current TypeScript compiler. */
import { runSteps } from './lib/steps.ts';

const TSC = 'node_modules/typescript-7/bin/tsc';
const PROJECTS = ['.', 'src', 'src/service-worker', 'server', 'scripts', 'tests'];

await runSteps(
    PROJECTS.map((project) => ({
        name: `types: ${project === '.' ? 'configuration' : project}`,
        command: ['node', TSC, '--project', project],
    }))
);
